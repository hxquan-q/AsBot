"""Run channel of the employee workbench.

An employee works in tasks. Every message they send in a task starts one run of the bot they
picked, on that bot's own ``message.received`` route, and the run's events come back on the same
HTTP request. Nothing goes through a messaging platform: the run sees a caller adapter that
supports no platform API and only vouches for the employee, so the MCP servers set to receive the
caller's identity get the business system token the employee signed in with. The token stays in
memory for that one run.

Until workbench accounts exist, the employee signs in with that token through a Business System
bot (the host bot), which decides who may use it exactly as its embedded chat page does.
"""

from __future__ import annotations

import asyncio
import contextlib
import copy
import dataclasses
import time
import typing
import uuid

import pydantic
from langbot_plugin.api.definition.abstract.platform import adapter as abstract_platform_adapter
from langbot_plugin.api.definition.abstract.platform import event_logger as abstract_platform_logger
from langbot_plugin.api.entities.builtin.platform import entities as platform_entities
from langbot_plugin.api.entities.builtin.platform import events as platform_events
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError
from langbot_plugin.api.entities.builtin.runner.delivery import DeliveryContext
from langbot_plugin.api.entities.builtin.runner.event import ActorContext, RawEventRef, SubjectContext
from langbot_plugin.api.entities.builtin.runner.input import AgentInput

from ....agent.runner.errors import (
    RunnerError,
    RunnerExecutionError,
    RunnerNotAuthorizedError,
    RunnerNotFoundError,
    RunnerProtocolError,
)
from ....agent.runner.execution_context import build_execution_query
from ....agent.runner.host_models import AgentBinding, AgentEventEnvelope
from ....agent.runner.pipeline_entry import build_pipeline_query
from ....i18n import t
from ....platform.adapters.bizsystem.adapter import BizSystemAdapter
from ....platform.adapters.bizsystem.auth import TokenError, TokenVerifier
from ....platform.adapters.bizsystem.types import ADAPTER_NAME, MAX_TEXT_LENGTH, Caller
from ....platform.botmgr import RuntimeBot
from ...application.contracts import ApplicationAPIException
from .bizsystem_assistant import admits_everyone

EVENT_TYPE = 'message.received'
# Run events the workbench shows; the same shape the run history returns.
FORWARDED_RESULTS = frozenset(
    {
        'message.delta',
        'message.completed',
        'tool.call.started',
        'tool.call.completed',
        'run.completed',
        'run.failed',
    }
)
VISIBLE_KEYS = ('type', 'data', 'sequence', 'timestamp', 'run_id', 'usage')
# A Runner's error text may name its endpoint or echo configuration, so the employee gets only
# these fields of run.failed; the run record keeps the text for the admin.
VISIBLE_FAILURE_KEYS = ('code', 'retryable')
# Same codes as the RequireAssistantQuota stage that guards the assistant's own chat.
QUOTA_DENIALS = {
    'exhausted': (429, 'assistant_monthly_tokens_exhausted'),
    'not_assigned': (403, 'assistant_owner_not_assigned'),
    'disabled': (403, 'assistant_disabled'),
}

TaskKey = tuple[str, str, str]


class WorkbenchError(Exception):
    """A workbench request that cannot be served; maps to an HTTP error."""

    def __init__(self, status: int, code: str, message: str):
        super().__init__(message)
        self.status = status
        self.code = code
        self.message = message


class _QuietLogger(abstract_platform_logger.AbstractEventLogger):
    """The caller adapter has no platform log to write to."""

    async def info(self, text, images=None, message_session_id=None, no_throw=True):
        pass

    async def debug(self, text, images=None, message_session_id=None, no_throw=True):
        pass

    async def warning(self, text, images=None, message_session_id=None, no_throw=True):
        pass

    async def error(self, text, images=None, message_session_id=None, no_throw=True):
        pass


class WorkbenchCaller(abstract_platform_adapter.AbstractMessagePlatformAdapter):
    """The adapter a workbench run sees in place of a messaging platform.

    It sends nothing, since the reply goes back over the workbench stream. It only names the
    employee for the MCP servers set to receive the caller's identity.
    """

    caller: Caller = pydantic.Field(exclude=True, repr=False)

    def get_supported_apis(self) -> list[str]:
        return []

    def get_caller_identity(self, message_event: platform_events.MessageEvent) -> dict | None:
        return {'user_id': self.caller.user_id, 'user_name': self.caller.user_name, 'token': self.caller.token}

    async def send_message(self, target_type: str, target_id: str, message: platform_message.MessageChain):
        raise NotSupportedError('send_message')

    async def reply_message(
        self,
        message_source: platform_events.MessageEvent,
        message: platform_message.MessageChain,
        quote_origin: bool = False,
    ):
        raise NotSupportedError('reply_message')

    def register_listener(self, event_type, callback):
        pass

    def unregister_listener(self, event_type, callback):
        pass

    async def run_async(self):
        pass

    async def kill(self) -> bool:
        return True


@dataclasses.dataclass
class WorkbenchRun:
    """A run that has started; the stream reads its frames from ``frames``."""

    key: TaskKey
    frames: asyncio.Queue
    task: asyncio.Task


@dataclasses.dataclass
class _Prepared:
    event: AgentEventEnvelope
    binding: AgentBinding
    bound_plugins: list[str] | None
    adapter_context: dict[str, typing.Any]


def launcher_id(user_id: str, task_uuid: str) -> str:
    """The private chat a task is, per employee: another employee never shares it."""
    return f'wb_{user_id}_{task_uuid}'


def conversation_id(user_id: str, task_uuid: str) -> str:
    return f'person_{launcher_id(user_id, task_uuid)}'


def build_event(workspace_uuid: str, bot_uuid: str, caller: Caller, task_uuid: str, text: str) -> AgentEventEnvelope:
    """The ``message.received`` event of one workbench message."""
    event_id = f'wb:{task_uuid}:{uuid.uuid4()}'
    chat_id = launcher_id(caller.user_id, task_uuid)
    return AgentEventEnvelope(
        event_id=event_id,
        event_type=EVENT_TYPE,
        event_time=int(time.time()),
        # Runners accept a fixed set of sources; the workbench is an API client, not a debug run.
        source='api',
        source_event_type=EVENT_TYPE,
        bot_id=bot_uuid,
        workspace_id=workspace_uuid,
        conversation_id=conversation_id(caller.user_id, task_uuid),
        actor=ActorContext(actor_type='user', actor_id=caller.user_id, actor_name=caller.user_name),
        subject=SubjectContext(subject_type='message', subject_id=event_id),
        input=AgentInput(text=text, contents=[{'type': 'text', 'text': text}]),
        delivery=DeliveryContext(
            surface='workbench',
            reply_target={'target_type': 'person', 'target_id': chat_id},
            supports_streaming=True,
            platform_capabilities={'supported_apis': []},
        ),
        raw_ref=RawEventRef(ref_id=event_id, storage_key=None),
    )


def _without_delivery(binding: AgentBinding) -> AgentBinding:
    """The run answers over the stream: no platform reply and no interaction cards."""
    policy = binding.delivery_policy.model_copy(update={'enable_reply': False, 'enable_interactions': False})
    return binding.model_copy(update={'delivery_policy': policy})


def _failure(exc: Exception) -> tuple[str, str]:
    """The error frame of a failed run: the debug stream's codes, each with a fixed sentence.

    Only Application API errors carry their own message, which is written for clients.
    """
    if isinstance(exc, ApplicationAPIException):
        return exc.error.code, exc.error.message
    if isinstance(exc, RunnerExecutionError):
        return exc.error_code or 'runner_execution_failed', t('Agent runner execution failed.')
    if isinstance(exc, RunnerNotFoundError):
        return 'runner_not_found', t('Agent runner temporarily unavailable. Please try again.')
    if isinstance(exc, RunnerNotAuthorizedError):
        return 'runner_not_authorized', t('Agent runner not authorized for this chat.')
    if isinstance(exc, RunnerProtocolError):
        return 'runner_protocol_error', t('The Agent runner returned an invalid response.')
    if isinstance(exc, ValueError):
        return 'invalid_request', t('Invalid request parameters')
    return 'runner_error', t('Agent runner execution failed.')


class WorkbenchRunService:
    """Starts and cancels the runs of workbench tasks; one run per task at a time."""

    def __init__(self, ap: typing.Any):
        self.ap = ap
        self._tasks: dict[TaskKey, asyncio.Task] = {}

    # -- sign-in ---------------------------------------------------------------

    async def _sign_in(self, host_bot_uuid: typing.Any, authorization: str | None) -> tuple[RuntimeBot, Caller]:
        runtime = (
            await self.ap.platform_mgr.resolve_public_bot(host_bot_uuid)
            if isinstance(host_bot_uuid, str) and host_bot_uuid
            else None
        )
        if runtime is None or not runtime.enable or not isinstance(runtime.adapter, BizSystemAdapter):
            raise WorkbenchError(404, 'host_not_found', 'no enabled business system bot with this uuid')
        try:
            caller = runtime.adapter.verifier.verify(authorization)
        except TokenError as exc:
            raise WorkbenchError(401, 'unauthorized', str(exc)) from exc
        return runtime, caller

    async def _admits(self, context, bot_uuid: str, config: dict, user_id: str) -> bool:
        if admits_everyone(config):
            return True
        return await self.ap.bot_service.is_bizsystem_employee_assigned(context, bot_uuid, user_id)

    async def _accepts(self, context, bot: dict, caller: Caller) -> bool:
        """Whether a Business System bot takes this employee's token and answers them."""
        if bot['adapter'] != ADAPTER_NAME or not bot['enable']:
            return False
        try:
            user = TokenVerifier(bot['adapter_config']).verify(f'Bearer {caller.token}')
        except (ValueError, TokenError):
            return False
        return user.user_id == caller.user_id and await self._admits(
            context, bot['uuid'], bot['adapter_config'], user.user_id
        )

    # -- runs ------------------------------------------------------------------

    async def send(self, authorization: str | None, task_uuid: str, payload: typing.Any) -> WorkbenchRun:
        """Start the run that answers one message of a task."""
        if not isinstance(payload, dict):
            raise WorkbenchError(400, 'bad_request', 'body must be a JSON object')
        task_uuid = _task_uuid(task_uuid)
        text = payload.get('text')
        if not isinstance(text, str) or not text.strip():
            raise WorkbenchError(400, 'bad_request', 'text is required')
        if len(text) > MAX_TEXT_LENGTH:
            raise WorkbenchError(400, 'bad_request', f'text is longer than {MAX_TEXT_LENGTH} characters')
        bot_uuid = payload.get('bot_uuid')
        if not isinstance(bot_uuid, str) or not bot_uuid:
            raise WorkbenchError(400, 'bad_request', 'bot_uuid is required')

        runtime, caller = await self._sign_in(payload.get('host_bot_uuid'), authorization)
        workspace_uuid = runtime.workspace_uuid
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            prepared = await self._prepare(runtime, caller, bot_uuid, task_uuid, text.strip())

        key = (workspace_uuid, caller.user_id, task_uuid)
        # Checked and claimed with no await in between, so two sends cannot both pass.
        if key in self._tasks:
            raise WorkbenchError(409, 'task_busy', 'this task is still answering the previous message')
        frames: asyncio.Queue = asyncio.Queue()
        task = asyncio.create_task(self._execute(workspace_uuid, prepared, frames))
        self._tasks[key] = task
        task.add_done_callback(lambda _: self._tasks.pop(key, None))
        return WorkbenchRun(key=key, frames=frames, task=task)

    async def cancel(self, authorization: str | None, task_uuid: str, payload: typing.Any) -> bool:
        """Stop the run a task is answering with; False if it is not running one."""
        host_bot_uuid = payload.get('host_bot_uuid') if isinstance(payload, dict) else None
        task_uuid = _task_uuid(task_uuid)
        runtime, caller = await self._sign_in(host_bot_uuid, authorization)
        task = self._tasks.get((runtime.workspace_uuid, caller.user_id, task_uuid))
        if task is None:
            return False
        task.cancel()
        return True

    async def _prepare(
        self, runtime: RuntimeBot, caller: Caller, bot_uuid: str, task_uuid: str, text: str
    ) -> _Prepared:
        host_uuid = runtime.bot_entity.uuid
        # Lookups across the host's bots; a context bound to the host bot is for the host's own run.
        lookup = dataclasses.replace(runtime.execution_context, bot_uuid=None)
        await self.ap.bot_service.register_bizsystem_employee(lookup, caller.user_id, caller.user_name)
        if not await self._admits(lookup, host_uuid, runtime.adapter.config, caller.user_id):
            raise WorkbenchError(403, 'not_assigned', 'this bot is not assigned to the user')

        bot = await self.ap.bot_service.get_bot(lookup, bot_uuid, include_secret=True)
        if bot is None:
            raise WorkbenchError(404, 'bot_not_found', 'no bot with this uuid')
        own_assistant = bot_uuid == await self.ap.bizsystem_assistant_service.assistant_bot_uuid(
            lookup, host_uuid, caller.user_id
        )
        if not own_assistant and not await self._accepts(lookup, bot, caller):
            raise WorkbenchError(403, 'not_assigned', 'this bot is not assigned to the user')

        context = dataclasses.replace(runtime.execution_context, bot_uuid=bot_uuid, query_uuid=str(uuid.uuid4()))
        event = build_event(context.workspace_uuid, bot_uuid, caller, task_uuid, text)
        route = self._route(bot, caller.user_id, task_uuid)
        adapter = WorkbenchCaller(config={}, logger=_QuietLogger(), caller=caller)

        if route['target_type'] == 'agent':
            agent = await self.ap.agent_service.get_agent(context, route['target_uuid'])
            binding = (
                RuntimeBot._agent_product_to_binding(agent, route, EVENT_TYPE, bot_uuid)
                if agent and agent.get('kind') == 'agent'
                else None
            )
            if binding is None:
                raise WorkbenchError(422, 'processor_not_found', "the bot's route has no usable Agent")
            # The orchestrator fills in the Agent's prompt for an entry Query.
            query = build_execution_query(event, [], context)
            query.adapter = adapter
            object.__setattr__(query, '_execution_context', context)
            return _Prepared(
                event, _without_delivery(binding), None, {'_entry_query': query, '_execution_context': context}
            )

        pipeline_uuid = route['target_uuid']
        pipeline = await self.ap.pipeline_service.get_pipeline(context, pipeline_uuid, include_secret=True)
        if not pipeline:
            raise WorkbenchError(422, 'processor_not_found', "the bot's route has no usable Pipeline")
        # The assistant's quota stage belongs to the Pipeline stages this run skips.
        denial = await self.ap.bizsystem_assistant_service.check_quota(context, pipeline_uuid)
        if denial is not None:
            status, code = QUOTA_DENIALS.get(denial['reason'], (403, 'assistant_disabled'))
            raise WorkbenchError(status, code, f'the assistant may not run now: {denial["reason"]}')
        pipeline_context = dataclasses.replace(context, pipeline_uuid=pipeline_uuid)
        query, binding, bound_plugins = await build_pipeline_query(
            self.ap, pipeline_context, event, pipeline_uuid, pipeline
        )
        if binding is None:
            raise WorkbenchError(422, 'processor_not_found', "the bot's route has no usable Pipeline")
        query.adapter = adapter
        return _Prepared(
            event,
            _without_delivery(binding),
            bound_plugins,
            {'_query': query, '_execution_context': pipeline_context, 'query_id': query.query_id},
        )

    @staticmethod
    def _route(bot: dict, user_id: str, task_uuid: str) -> dict:
        """The bot's ``message.received`` route for the task's private chat."""
        chat_id = launcher_id(user_id, task_uuid)
        probe = platform_events.MessageReceivedEvent(
            message_chain=platform_message.MessageChain([]),
            sender=platform_entities.User(id=user_id),
            chat_type=platform_entities.ChatType.PRIVATE,
            chat_id=chat_id,
            timestamp=time.time(),
            bot_uuid=bot['uuid'],
        )
        bindings = RuntimeBot._get_event_bindings_from_value(bot.get('event_bindings'))
        selected, _ = RuntimeBot._evaluate_eba_event_bindings(bindings, probe, EVENT_TYPE)
        if not selected or selected.get('target_type') not in {'agent', 'pipeline'}:
            raise WorkbenchError(422, 'no_route', 'the bot routes no Agent or Pipeline for messages')
        return selected

    async def _execute(self, workspace_uuid: str, prepared: _Prepared, frames: asyncio.Queue) -> None:
        run_ids: list[str] = []

        async def observe(result: dict) -> None:
            if result.get('run_id') and not run_ids:
                run_ids.append(str(result['run_id']))
            if result.get('type') in FORWARDED_RESULTS:
                visible = {key: result[key] for key in VISIBLE_KEYS if key in result}
                if visible['type'] == 'run.failed':
                    failure = visible['data']
                    visible['data'] = {key: failure[key] for key in VISIBLE_FAILURE_KEYS if key in failure}
                frames.put_nowait({'kind': 'result', 'data': copy.deepcopy(visible)})

        adapter_context = {**prepared.adapter_context, '_result_observer': observe}
        try:
            # The stream outlives the request, so the run binds its Workspace itself.
            async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
                stream = self.ap.agent_run_orchestrator.run(
                    prepared.event,
                    prepared.binding,
                    bound_plugins=prepared.bound_plugins,
                    adapter_context=adapter_context,
                )
                async with contextlib.aclosing(stream):
                    async for _ in stream:
                        pass
            frames.put_nowait({'kind': 'completed', 'data': {'run_id': run_ids[0] if run_ids else None}})
        except asyncio.CancelledError:
            frames.put_nowait({'kind': 'error', 'code': 'cancelled', 'msg': 'the run was cancelled'})
            raise
        except Exception as exc:
            # Runner errors are recorded with the run. The employee sees only a code, so log the rest.
            if not isinstance(exc, (ApplicationAPIException, RunnerError)):
                self.ap.logger.exception('Workbench run failed')
            code, message = _failure(exc)
            frames.put_nowait({'kind': 'error', 'code': code, 'msg': message})


def _task_uuid(value: str) -> str:
    try:
        return str(uuid.UUID(value))
    except (TypeError, ValueError) as exc:
        raise WorkbenchError(400, 'bad_request', 'task id must be a uuid') from exc


__all__ = ['WorkbenchCaller', 'WorkbenchError', 'WorkbenchRun', 'WorkbenchRunService', 'build_event']
