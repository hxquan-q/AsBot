"""Personal assistants that business system employees configure for themselves.

An employee opens the assistant page of a Business System bot (the host bot) whose
adapter config enables ``personal_assistant``. Their assistant is an ordinary bot on
the personal WeChat adapter, routed to its own LocalAgent Pipeline that uses a company
model, the company skills the employee picked and the remote MCP servers the employee
added. The ``bizsystem_assistant*`` tables record who owns which of these resources.
"""

from __future__ import annotations

import asyncio
import copy
import datetime
import time
import typing
import uuid

import sqlalchemy

from ....core.errors import TaskCapacityError
from ....entity.persistence import bot as persistence_bot
from ....entity.persistence import pipeline as persistence_pipeline
from ....entity.persistence.bizsystem import (
    BizSystemAssistant,
    BizSystemAssistantMCPServer,
    BizSystemAssistantUsage,
    BizSystemEmployee,
    BizSystemEmployeeRole,
    BizSystemRoleBot,
)
from ....i18n import language_scope, t
from ....i18n.workspace import get_workspace_language
from ....persistence.dialect import upsert_insert
from ....provider.tools.loaders.mcp import PERSONAL_MCP_SERVER_PREFIX
from ....utils.outbound_url import UnsafeOutboundUrlError, assert_safe_outbound_url
from ....workspace.errors import WorkspaceNotFoundError
from .pipeline import default_stage_order
from .tenant import TenantContext, require_workspace_uuid, scope_statement

if typing.TYPE_CHECKING:
    from ....core.app import Application

LOCAL_AGENT_RUNNER = 'plugin:langbot-team/LocalAgent/default'
LOCAL_AGENT_PLUGIN = {'author': 'langbot-team', 'name': 'LocalAgent'}
WECHAT_ADAPTER = 'openclaw-weixin'
QUOTA_STAGE = 'RequireAssistantQuota'
DEFAULT_MONTHLY_TOKENS = 1_000_000
MAX_MCP_SERVERS = 10
# A QR code is valid for three minutes; one retry keeps a session under ten.
WECHAT_LOGIN_TTL = 600


class AssistantError(Exception):
    """A request the assistant page made that cannot be served; maps to an HTTP error."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


def assistant_enabled(host_config: dict) -> bool:
    return host_config.get('personal_assistant') is True


def admits_everyone(host_config: dict) -> bool:
    """Whether a host bot answers every employee; any ``employee_access`` but the default
    ``all`` admits the employees whose roles grant the bot only."""
    return str(host_config.get('employee_access') or 'all') == 'all'


def employee_assignments(
    workspace_uuid: str, user_id: str | None = None, bot_uuid: str | None = None
) -> sqlalchemy.Select:
    """``(user_id, bot_uuid)`` of the bots the Workspace's employees are granted, optionally of one employee or bot.

    An employee is granted the bots of every role they hold; a bot that admits granted employees
    only answers them.
    """
    statement = (
        sqlalchemy.select(BizSystemEmployeeRole.user_id, BizSystemRoleBot.bot_uuid)
        .join(
            BizSystemRoleBot,
            sqlalchemy.and_(
                BizSystemRoleBot.workspace_uuid == BizSystemEmployeeRole.workspace_uuid,
                BizSystemRoleBot.role_id == BizSystemEmployeeRole.role_id,
            ),
        )
        .where(BizSystemEmployeeRole.workspace_uuid == workspace_uuid)
        # Two roles of one employee may grant the same bot.
        .distinct()
    )
    if user_id is not None:
        statement = statement.where(BizSystemEmployeeRole.user_id == user_id)
    if bot_uuid is not None:
        statement = statement.where(BizSystemRoleBot.bot_uuid == bot_uuid)
    return statement


def role_sizes(workspace_uuid: str) -> sqlalchemy.Select:
    """``(role_id, employees)`` of every role of the Workspace that has holders."""
    return (
        sqlalchemy.select(BizSystemEmployeeRole.role_id, sqlalchemy.func.count(BizSystemEmployeeRole.id))
        .where(BizSystemEmployeeRole.workspace_uuid == workspace_uuid)
        .group_by(BizSystemEmployeeRole.role_id)
    )


def department_sizes(workspace_uuid: str) -> sqlalchemy.Select:
    """``(department_id, employees)`` of every department of the Workspace that has employees."""
    return (
        sqlalchemy.select(BizSystemEmployee.department_id, sqlalchemy.func.count(BizSystemEmployee.id))
        .where(BizSystemEmployee.workspace_uuid == workspace_uuid, BizSystemEmployee.department_id.is_not(None))
        .group_by(BizSystemEmployee.department_id)
    )


def monthly_token_limit(host_config: dict) -> int:
    """Tokens an assistant may use per month under this host bot; 0 means no limit."""
    return max(int(host_config.get('assistant_monthly_tokens', DEFAULT_MONTHLY_TOKENS) or 0), 0)


def current_month() -> str:
    return datetime.datetime.now().strftime('%Y-%m')


class BizSystemAssistantService:
    ap: Application

    def __init__(self, ap: Application) -> None:
        self.ap = ap
        # (workspace_uuid, assistant_id) -> WeChat login session. Process-local, like
        # the console's credential exchanges.
        self._wechat_logins: dict[tuple[str, int], dict] = {}
        # (workspace_uuid, host_bot_uuid, user_id) -> lock held while one employee's
        # assistant changes: its Pipeline bindings are read, changed and written back whole.
        self._locks: dict[tuple[str, str, str], asyncio.Lock] = {}

    def _lock(self, context: TenantContext, host_bot_uuid: str, user_id: str) -> asyncio.Lock:
        return self._locks.setdefault((require_workspace_uuid(context), host_bot_uuid, user_id), asyncio.Lock())

    # -- lookups ---------------------------------------------------------------

    async def _assistant(self, context: TenantContext, *conditions) -> BizSystemAssistant | None:
        result = await self.ap.persistence_mgr.execute_async(
            scope_statement(sqlalchemy.select(BizSystemAssistant).where(*conditions), BizSystemAssistant, context)
        )
        return result.first()

    async def _own_assistant(self, context: TenantContext, host_bot_uuid: str, user_id: str) -> BizSystemAssistant:
        assistant = await self._assistant(
            context,
            BizSystemAssistant.host_bot_uuid == host_bot_uuid,
            BizSystemAssistant.user_id == user_id,
        )
        if assistant is None:
            raise AssistantError(404, 'no_assistant', 'set up the assistant first')
        return assistant

    async def _own_mcp_servers(self, context: TenantContext, assistant_id: int) -> list[BizSystemAssistantMCPServer]:
        result = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(BizSystemAssistantMCPServer)
                .where(BizSystemAssistantMCPServer.assistant_id == assistant_id)
                .order_by(BizSystemAssistantMCPServer.id),
                BizSystemAssistantMCPServer,
                context,
            )
        )
        return list(result.all())

    async def _used_tokens(self, context: TenantContext, assistant_id: int, month: str) -> int:
        result = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(BizSystemAssistantUsage.total_tokens).where(
                    BizSystemAssistantUsage.assistant_id == assistant_id,
                    BizSystemAssistantUsage.month == month,
                ),
                BizSystemAssistantUsage,
                context,
            )
        )
        return int(result.scalar() or 0)

    async def _models(self, context: TenantContext) -> list[dict]:
        return [
            {'uuid': model['uuid'], 'name': model['name']}
            for model in await self.ap.llm_model_service.get_llm_models(context)
        ]

    async def _skills(self, context: TenantContext) -> list[dict]:
        return [
            {
                'name': skill['name'],
                'display_name': skill.get('display_name') or skill['name'],
                'description': skill.get('description') or '',
            }
            for skill in await self.ap.skill_service.list_skills(context)
        ]

    @staticmethod
    def _require_enabled(host_config: dict) -> None:
        if not assistant_enabled(host_config):
            raise AssistantError(403, 'assistant_disabled', 'personal assistants are turned off for this bot')

    # -- page --------------------------------------------------------------------

    async def overview(self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str) -> dict:
        """Everything the assistant page shows to one employee."""
        if not assistant_enabled(host_config):
            return {'enabled': False, 'assistant': None, 'models': [], 'skills': [], 'usage': None}
        assistant = await self._assistant(
            context,
            BizSystemAssistant.host_bot_uuid == host_bot_uuid,
            BizSystemAssistant.user_id == user_id,
        )
        month = current_month()
        return {
            'enabled': True,
            'assistant': await self._describe(context, assistant) if assistant is not None else None,
            'models': await self._models(context),
            'skills': await self._skills(context),
            'usage': {
                'month': month,
                'used': await self._used_tokens(context, assistant.id, month) if assistant is not None else 0,
                'limit': monthly_token_limit(host_config),
            },
        }

    async def _describe(self, context: TenantContext, assistant: BizSystemAssistant) -> dict:
        pipeline = await self.ap.pipeline_service.get_pipeline(context, assistant.pipeline_uuid, include_secret=True)
        local = (
            (((pipeline or {}).get('config') or {}).get('ai') or {})
            .get('runner_config', {})
            .get(LOCAL_AGENT_RUNNER, {})
        )
        prompt = local.get('prompt') or []
        prefs = (pipeline or {}).get('extensions_preferences') or {}
        return {
            'bot_uuid': assistant.bot_uuid,
            'model_uuid': (local.get('model') or {}).get('primary') or '',
            'system_prompt': prompt[0].get('content', '') if prompt else '',
            'skills': prefs.get('skills') or [],
            'wechat': await self._wechat_state(context, assistant),
            'mcp_servers': await self._describe_mcp_servers(context, assistant.id),
        }

    async def _wechat_state(self, context: TenantContext, assistant: BizSystemAssistant) -> dict:
        bot = await self.ap.bot_service.get_bot(context, assistant.bot_uuid, include_secret=True)
        config = (bot or {}).get('adapter_config') or {}
        if not config.get('token'):
            return {'status': 'unbound'}
        runtime = await self.ap.platform_mgr.get_bot_by_uuid(context, assistant.bot_uuid)
        action = runtime.task_context.current_action if runtime is not None else ''
        status = {'Running...': 'running', 'Exited with error.': 'error'}.get(action, 'stopped')
        return {'status': status}

    async def _describe_mcp_servers(self, context: TenantContext, assistant_id: int) -> list[dict]:
        owned = {row.server_uuid: row for row in await self._own_mcp_servers(context, assistant_id)}
        if not owned:
            return []
        servers = await self.ap.mcp_service.get_mcp_servers(context, contain_runtime_info=True)
        described = []
        for server in servers:
            row = owned.get(server['uuid'])
            if row is None:
                continue
            info = server.get('runtime_info') or {}
            described.append(
                {
                    'id': row.id,
                    'label': row.label,
                    'url': (server.get('extra_args') or {}).get('url', ''),
                    'status': info.get('status') or 'connecting',
                    'tool_count': info.get('tool_count') or 0,
                    'error': info.get('error_message'),
                }
            )
        return sorted(described, key=lambda item: item['id'])

    # -- setup -------------------------------------------------------------------

    async def save(
        self,
        context: TenantContext,
        host_bot_uuid: str,
        host_config: dict,
        user_id: str,
        user_name: str,
        data: dict,
    ) -> None:
        """Create the employee's assistant, or change its model, prompt and skills."""
        self._require_enabled(host_config)
        model_uuid = data.get('model_uuid')
        system_prompt = data.get('system_prompt', '')
        skills = data.get('skills', [])
        if not isinstance(model_uuid, str) or model_uuid not in {m['uuid'] for m in await self._models(context)}:
            raise AssistantError(400, 'bad_request', 'model_uuid must name one of the company models')
        if not isinstance(system_prompt, str):
            raise AssistantError(400, 'bad_request', 'system_prompt must be a string')
        library = {skill['name'] for skill in await self._skills(context)}
        if not isinstance(skills, list) or any(not isinstance(name, str) or name not in library for name in skills):
            raise AssistantError(400, 'bad_request', 'skills must name company skills')
        skills = list(dict.fromkeys(skills))

        async with self._lock(context, host_bot_uuid, user_id):
            assistant = await self._assistant(
                context,
                BizSystemAssistant.host_bot_uuid == host_bot_uuid,
                BizSystemAssistant.user_id == user_id,
            )
            if assistant is None:
                await self._create(context, host_bot_uuid, user_id, user_name, model_uuid, system_prompt, skills)
                return
            await self.ap.pipeline_service.configure_local_agent(
                context, assistant.pipeline_uuid, model_uuid, system_prompt, []
            )
            await self._bind_extensions(
                context,
                assistant.pipeline_uuid,
                servers=await self._own_server_uuids(context, assistant),
                skills=skills,
            )

    async def _create(
        self,
        context: TenantContext,
        host_bot_uuid: str,
        user_id: str,
        user_name: str,
        model_uuid: str,
        system_prompt: str,
        skills: list[str],
    ) -> None:
        pipelines = self.ap.pipeline_service
        with language_scope(await get_workspace_language(self.ap, require_workspace_uuid(context))):
            name = t('{name} (personal assistant)', name=user_name or user_id)
        config = await pipelines.get_default_pipeline_config(context, LOCAL_AGENT_RUNNER)
        # Box runs code and files for company Agents; a personal assistant does not get it.
        config['ai']['runner_config'][LOCAL_AGENT_RUNNER]['box-enabled'] = False
        pipeline_uuid = await pipelines.create_pipeline(
            context, {'name': name, 'description': '', 'emoji': '🤖', 'config': config}
        )
        bot_uuid = None
        try:
            stages = copy.copy(default_stage_order)
            stages.insert(stages.index('RequireRateLimitOccupancy'), QUOTA_STAGE)
            await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.update(persistence_pipeline.LegacyPipeline)
                    .where(persistence_pipeline.LegacyPipeline.uuid == pipeline_uuid)
                    .values(stages=stages),
                    persistence_pipeline.LegacyPipeline,
                    context,
                )
            )
            # Reloads the Pipeline, so the quota stage applies from here on.
            await pipelines.configure_local_agent(context, pipeline_uuid, model_uuid, system_prompt, [])
            await self._bind_extensions(context, pipeline_uuid, servers=[], skills=skills)
            # Disabled until the employee binds their WeChat account.
            bot_uuid = await self.ap.bot_service.create_bot(
                context,
                {
                    'name': name,
                    'description': '',
                    'adapter': WECHAT_ADAPTER,
                    'adapter_config': self._wechat_config(),
                    'enable': False,
                    'event_bindings': [
                        {
                            'id': str(uuid.uuid4()),
                            'event_pattern': 'message.received',
                            'target_type': 'pipeline',
                            'target_uuid': pipeline_uuid,
                            'filters': [{'field': 'chat_type', 'operator': 'eq', 'value': 'person'}],
                            'priority': 0,
                            'enabled': True,
                            'description': 'Private chat: respond directly',
                            'order': 0,
                        }
                    ],
                },
            )
            await self.ap.persistence_mgr.execute_async(
                sqlalchemy.insert(BizSystemAssistant).values(
                    workspace_uuid=require_workspace_uuid(context),
                    host_bot_uuid=host_bot_uuid,
                    user_id=user_id,
                    bot_uuid=bot_uuid,
                    pipeline_uuid=pipeline_uuid,
                )
            )
        except Exception:
            # Leave no half-built assistant behind; the employee can simply save again.
            if bot_uuid is not None:
                await self.ap.bot_service.delete_bot(context, bot_uuid)
            await pipelines.delete_pipeline(context, pipeline_uuid)
            raise

    @staticmethod
    def _wechat_config(**credentials) -> dict:
        from langbot.libs.openclaw_weixin_api.client import DEFAULT_BASE_URL

        return {
            'base_url': DEFAULT_BASE_URL,
            'token': '',
            'account_id': 'openclaw-weixin',
            'poll_timeout': 35,
            'voice_delivery': 'file',
            **credentials,
        }

    async def _bind_extensions(
        self, context: TenantContext, pipeline_uuid: str, *, servers: list[str], skills: list[str]
    ) -> None:
        """Bind the Pipeline to exactly these MCP servers and skills, and LocalAgent, nothing else.

        The Pipeline reloads afterwards.
        """
        await self.ap.pipeline_service.update_pipeline_extensions(
            context,
            pipeline_uuid,
            # The LocalAgent runner is a plugin; without it the Pipeline cannot answer.
            bound_plugins=[dict(LOCAL_AGENT_PLUGIN)],
            bound_mcp_servers=servers,
            enable_all_plugins=False,
            enable_all_mcp_servers=False,
            bound_skills=skills,
            enable_all_skills=False,
            workspace_operations=[],
            allow_reminders=False,
        )

    async def _bound_skills(self, context: TenantContext, assistant: BizSystemAssistant) -> list[str]:
        pipeline = await self.ap.pipeline_service.get_pipeline(context, assistant.pipeline_uuid)
        return ((pipeline or {}).get('extensions_preferences') or {}).get('skills') or []

    async def _own_server_uuids(self, context: TenantContext, assistant: BizSystemAssistant) -> list[str]:
        return [row.server_uuid for row in await self._own_mcp_servers(context, assistant.id)]

    # -- WeChat ------------------------------------------------------------------

    def _login_key(self, context: TenantContext, assistant: BizSystemAssistant) -> tuple[str, int]:
        return (require_workspace_uuid(context), assistant.id)

    def _cancel_login(self, key: tuple[str, int]) -> None:
        session = self._wechat_logins.pop(key, None)
        if session is not None and not session['task'].done():
            session['task'].cancel()

    def _drop_expired_logins(self) -> None:
        now = time.time()
        for key, session in list(self._wechat_logins.items()):
            if now - session['created_at'] > WECHAT_LOGIN_TTL:
                self._cancel_login(key)

    async def start_wechat_login(
        self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str
    ) -> dict:
        """Start a QR login for the assistant's WeChat account; the QR code follows shortly."""
        from langbot.libs.openclaw_weixin_api.client import DEFAULT_BASE_URL, OpenClawWeixinClient

        self._require_enabled(host_config)
        assistant = await self._own_assistant(context, host_bot_uuid, user_id)
        self._drop_expired_logins()
        key = self._login_key(context, assistant)
        self._cancel_login(key)

        loop = asyncio.get_running_loop()
        session: dict[str, typing.Any] = {
            'status': 'pending',
            'qr_data_url': None,
            'error': None,
            'created_at': time.time(),
            'task': None,
        }
        qr_ready = asyncio.Event()
        client = OpenClawWeixinClient(base_url=DEFAULT_BASE_URL, token='')

        def on_qrcode(qr_data_url: str, _qr_url: str) -> None:
            def update() -> None:
                session['qr_data_url'] = qr_data_url
                session['status'] = 'waiting'
                qr_ready.set()

            loop.call_soon_threadsafe(update)

        async def run_login() -> None:
            try:
                result = await client.login(max_retries=1, poll_timeout_ms=180_000, on_qrcode=on_qrcode)
                await self._bind_wechat(context, assistant.bot_uuid, result)
                session['status'] = 'success'
                session['qr_data_url'] = None
            except asyncio.CancelledError:
                session['status'] = 'cancelled'
                raise
            except Exception as exc:
                message = str(exc).lower()
                session['status'] = 'error'
                # The same wording the console's WeChat login uses to spot an unscanned QR code.
                session['error'] = (
                    'expired' if 'expired' in message or 'max retries exceeded' in message else 'login_failed'
                )
                self.ap.logger.warning(f'Personal assistant WeChat login failed: {type(exc).__name__}')
            finally:
                qr_ready.set()
                await client.close()

        coro = run_login()
        try:
            wrapper = self.ap.task_mgr.create_user_task(
                coro,
                kind='platform-adapter-credential-exchange',
                name=f'bizsystem-assistant-wechat-{assistant.id}',
                label='personal assistant WeChat login',
                instance_uuid=context.instance_uuid,
                workspace_uuid=require_workspace_uuid(context),
                placement_generation=context.placement_generation,
            )
        except TaskCapacityError:
            coro.close()
            raise AssistantError(429, 'busy', 'too many logins in progress, try again later')
        session['task'] = wrapper.task
        self._wechat_logins[key] = session
        try:
            await asyncio.wait_for(qr_ready.wait(), timeout=10)
        except asyncio.TimeoutError:
            pass
        return self._login_view(session)

    async def wechat_login_status(
        self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str
    ) -> dict:
        self._require_enabled(host_config)
        assistant = await self._own_assistant(context, host_bot_uuid, user_id)
        session = self._wechat_logins.get(self._login_key(context, assistant))
        if session is None:
            return {'status': 'none', 'qr_data_url': None, 'error': None}
        return self._login_view(session)

    async def cancel_wechat_login(
        self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str
    ) -> None:
        self._require_enabled(host_config)
        assistant = await self._own_assistant(context, host_bot_uuid, user_id)
        self._cancel_login(self._login_key(context, assistant))

    async def unbind_wechat(self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str) -> None:
        """Forget the WeChat account and stop the assistant's bot."""
        self._require_enabled(host_config)
        assistant = await self._own_assistant(context, host_bot_uuid, user_id)
        # A login still waiting for its QR code would bind the account again.
        self._cancel_login(self._login_key(context, assistant))
        await self.ap.bot_service.update_bot(
            context, assistant.bot_uuid, {'adapter_config': self._wechat_config(), 'enable': False}
        )

    @staticmethod
    def _login_view(session: dict) -> dict:
        # The token stays on the server; the page sees the QR code and the outcome only.
        return {'status': session['status'], 'qr_data_url': session['qr_data_url'], 'error': session['error']}

    async def _bind_wechat(self, context: TenantContext, bot_uuid: str, result) -> None:
        bot = await self.ap.bot_service.get_bot(context, bot_uuid, include_secret=True)
        if bot is None:
            raise AssistantError(404, 'no_assistant', 'the assistant bot no longer exists')
        # update_bot replaces the whole adapter config.
        config = {
            **(bot.get('adapter_config') or {}),
            'token': result.token,
            'base_url': result.base_url or self._wechat_config()['base_url'],
            'account_id': result.account_id or 'openclaw-weixin',
        }
        await self.ap.bot_service.update_bot(context, bot_uuid, {'adapter_config': config, 'enable': True})

    # -- MCP ---------------------------------------------------------------------

    async def add_mcp_server(
        self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str, data: dict
    ) -> None:
        """Connect a remote MCP server that only this employee's assistant uses."""
        self._require_enabled(host_config)
        label = data.get('label')
        url = data.get('url')
        headers = data.get('headers') or {}
        if not isinstance(label, str) or not label.strip() or len(label) > 255:
            raise AssistantError(400, 'bad_request', 'label is required (at most 255 characters)')
        if not isinstance(headers, dict) or any(
            not isinstance(k, str) or not isinstance(v, str) for k, v in headers.items()
        ):
            raise AssistantError(400, 'bad_request', 'headers must map names to strings')
        if not isinstance(url, str):
            raise AssistantError(400, 'bad_request', 'url is required')
        try:
            # Employees are not administrators: they may reach public endpoints only.
            await asyncio.to_thread(assert_safe_outbound_url, url)
        except UnsafeOutboundUrlError as exc:
            raise AssistantError(400, 'bad_request', f'url is not allowed: {exc}') from exc

        async with self._lock(context, host_bot_uuid, user_id):
            assistant = await self._own_assistant(context, host_bot_uuid, user_id)
            servers = await self._own_server_uuids(context, assistant)
            if len(servers) >= MAX_MCP_SERVERS:
                raise AssistantError(409, 'too_many', f'an assistant connects at most {MAX_MCP_SERVERS} MCP servers')

            server_uuid = await self.ap.mcp_service.create_mcp_server(
                context,
                {
                    'name': f'{PERSONAL_MCP_SERVER_PREFIX}{assistant.id}-{uuid.uuid4().hex[:8]}',
                    'mode': 'remote',
                    'enable': True,
                    'extra_args': {'url': url, 'headers': headers, 'timeout': 10},
                },
            )
            try:
                await self.ap.persistence_mgr.execute_async(
                    sqlalchemy.insert(BizSystemAssistantMCPServer).values(
                        workspace_uuid=require_workspace_uuid(context),
                        assistant_id=assistant.id,
                        server_uuid=server_uuid,
                        label=label.strip(),
                    )
                )
            except Exception:
                # An unowned personal server would be bound by no one and never deleted.
                await self.ap.mcp_service.delete_mcp_server(context, server_uuid)
                raise
            await self._bind_extensions(
                context,
                assistant.pipeline_uuid,
                servers=[*servers, server_uuid],
                skills=await self._bound_skills(context, assistant),
            )

    async def delete_mcp_server(
        self, context: TenantContext, host_bot_uuid: str, host_config: dict, user_id: str, server_id: typing.Any
    ) -> None:
        self._require_enabled(host_config)
        async with self._lock(context, host_bot_uuid, user_id):
            assistant = await self._own_assistant(context, host_bot_uuid, user_id)
            rows = await self._own_mcp_servers(context, assistant.id)
            row = next((r for r in rows if r.id == server_id), None)
            if row is None:
                raise AssistantError(404, 'not_found', 'MCP server not found')
            # Unbind first so the Pipeline never points at a deleted server.
            await self._bind_extensions(
                context,
                assistant.pipeline_uuid,
                servers=[r.server_uuid for r in rows if r.id != row.id],
                skills=await self._bound_skills(context, assistant),
            )
            # The ownership row goes with the server (ON DELETE CASCADE).
            await self.ap.mcp_service.delete_mcp_server(context, row.server_uuid)

    async def assistant_bot_uuid(self, context: TenantContext, host_bot_uuid: str, user_id: str) -> str | None:
        """The bot of the employee's assistant under this host bot; None if they have none."""
        assistant = await self._assistant(
            context,
            BizSystemAssistant.host_bot_uuid == host_bot_uuid,
            BizSystemAssistant.user_id == user_id,
        )
        return assistant.bot_uuid if assistant is not None else None

    # -- quota -------------------------------------------------------------------

    async def check_quota(self, context: TenantContext, pipeline_uuid: str) -> dict | None:
        """Why the assistant answering through this Pipeline may not run now; None if it may."""
        assistant = await self._assistant(context, BizSystemAssistant.pipeline_uuid == pipeline_uuid)
        if assistant is None:
            # A copy an administrator made of an assistant's Pipeline is a company Pipeline.
            return None
        host = await self.ap.bot_service.get_bot(context, assistant.host_bot_uuid, include_secret=True)
        host_config = (host or {}).get('adapter_config') or {}
        if not assistant_enabled(host_config):
            return {'reason': 'disabled'}
        if not admits_everyone(host_config) and not await self.ap.bot_service.is_bizsystem_employee_assigned(
            context, assistant.host_bot_uuid, assistant.user_id
        ):
            return {'reason': 'not_assigned'}
        limit = monthly_token_limit(host_config)
        if limit == 0:
            return None
        used = await self._used_tokens(context, assistant.id, current_month())
        if used < limit:
            return None
        return {'reason': 'exhausted', 'limit': limit, 'used': used}

    async def record_usage(self, context: TenantContext, bot_uuid: str, tokens: int) -> None:
        """Add a model call's tokens to the month of the assistant that owns this bot, if any."""
        assistant = await self._assistant(context, BizSystemAssistant.bot_uuid == bot_uuid)
        if assistant is None or not tokens:
            return
        statement = upsert_insert(self.ap.persistence_mgr, BizSystemAssistantUsage).values(
            workspace_uuid=require_workspace_uuid(context),
            assistant_id=assistant.id,
            month=current_month(),
            total_tokens=int(tokens),
        )
        await self.ap.persistence_mgr.execute_async(
            statement.on_conflict_do_update(
                index_elements=[BizSystemAssistantUsage.assistant_id, BizSystemAssistantUsage.month],
                set_={'total_tokens': BizSystemAssistantUsage.total_tokens + statement.excluded.total_tokens},
            )
        )

    # -- administration ----------------------------------------------------------

    async def summaries(self, context: TenantContext, host_bot_uuid: str) -> dict[str, dict]:
        """Per employee of a host bot: their assistant's bot, whether it runs, and this month's tokens."""
        month = current_month()
        result = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(
                    BizSystemAssistant.user_id,
                    BizSystemAssistant.bot_uuid,
                    persistence_bot.Bot.enable,
                    BizSystemAssistantUsage.total_tokens,
                )
                .join(
                    persistence_bot.Bot,
                    sqlalchemy.and_(
                        persistence_bot.Bot.workspace_uuid == BizSystemAssistant.workspace_uuid,
                        persistence_bot.Bot.uuid == BizSystemAssistant.bot_uuid,
                    ),
                )
                .outerjoin(
                    BizSystemAssistantUsage,
                    sqlalchemy.and_(
                        BizSystemAssistantUsage.assistant_id == BizSystemAssistant.id,
                        BizSystemAssistantUsage.month == month,
                    ),
                )
                .where(BizSystemAssistant.host_bot_uuid == host_bot_uuid),
                BizSystemAssistant,
                context,
            )
        )
        return {
            row.user_id: {
                'bot_uuid': row.bot_uuid,
                'bot_enabled': bool(row.enable),
                'month_tokens': int(row.total_tokens or 0),
            }
            for row in result.all()
        }

    async def delete_bot(
        self,
        context: TenantContext,
        bot_uuid: str,
        delete: typing.Callable[[TenantContext, str], typing.Awaitable[None]],
    ) -> None:
        """Delete a bot with ``delete``, and what its deletion would leave running for no one.

        A host bot takes its employees' assistants with it; an assistant's bot takes the
        assistant's MCP servers and Pipeline.
        """
        hosted = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(BizSystemAssistant.bot_uuid).where(BizSystemAssistant.host_bot_uuid == bot_uuid),
                BizSystemAssistant,
                context,
            )
        )
        for (assistant_bot_uuid,) in hosted.all():
            await self.ap.bot_service.delete_bot(context, assistant_bot_uuid)

        assistant = await self._assistant(context, BizSystemAssistant.bot_uuid == bot_uuid)
        if assistant is None:
            await delete(context, bot_uuid)
            return
        # Held until the assistant row is gone, so an addition cannot create a server meanwhile.
        async with self._lock(context, assistant.host_bot_uuid, assistant.user_id):
            self._cancel_login(self._login_key(context, assistant))
            # Each ownership row goes with its server (ON DELETE CASCADE).
            for row in await self._own_mcp_servers(context, assistant.id):
                await self.ap.mcp_service.delete_mcp_server(context, row.server_uuid)
            # The assistant row goes with its bot (ON DELETE CASCADE).
            await delete(context, bot_uuid)
        # Only now: a Pipeline that a bot still routes to cannot be deleted.
        try:
            await self.ap.pipeline_service.delete_pipeline(context, assistant.pipeline_uuid)
        except WorkspaceNotFoundError:
            # An administrator deleted it already; nothing ties the Pipeline to the assistant row.
            pass
