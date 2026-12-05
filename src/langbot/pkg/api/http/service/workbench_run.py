"""Run channel of the employee workbench.

An employee works in tasks. Every message they send in a task starts one run of the task's bot,
on that bot's own ``message.received`` route, and the run's events come back on the same HTTP
request. Nothing goes through a messaging platform: the run sees a caller adapter that supports
no platform API and names the employee without vouching for them, since a workbench account
carries no business system identity.
"""

from __future__ import annotations

import asyncio
import contextlib
import copy
import dataclasses
import time
import typing
import uuid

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
from ....platform.botmgr import RuntimeBot
from ...application.contracts import ApplicationAPIException
from ..context import ExecutionContext, PrincipalContext, PrincipalType

if typing.TYPE_CHECKING:
    from .workbench_account import WorkbenchEmployee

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
CANCELLED_FRAME = {'kind': 'error', 'code': 'cancelled', 'msg': 'the run was cancelled'}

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

    It sends nothing, since the reply goes back over the workbench stream. It has no business
    system identity to vouch for, so MCP servers set to receive the caller's identity get none.
    """

    user_id: str
    user_name: str

    def get_supported_apis(self) -> list[str]:
        return []

    def get_caller_identity(self, message_event: platform_events.MessageEvent) -> dict | None:
        return None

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


def build_event(employee: WorkbenchEmployee, bot_uuid: str, task_uuid: str, text: str) -> AgentEventEnvelope:
    """The ``message.received`` event of one workbench message."""
    event_id = f'wb:{task_uuid}:{uuid.uuid4()}'
    chat_id = launcher_id(employee.user_id, task_uuid)
    return AgentEventEnvelope(
        event_id=event_id,
        event_type=EVENT_TYPE,
        event_time=int(time.time()),
        # Runners accept a fixed set of sources; the workbench is an API client, not a debug run.
        source='api',
        source_event_type=EVENT_TYPE,
        bot_id=bot_uuid,
        workspace_id=employee.workspace_uuid,
        conversation_id=conversation_id(employee.user_id, task_uuid),
        actor=ActorContext(actor_type='user', actor_id=employee.user_id, actor_name=employee.user_name),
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


def visible_frame(result: dict) -> dict | None:
    """The stream frame of one run event, or None for an event the employee does not see.

    Live runs and the task history both go through here, so both show the same frames.
    """
    if result.get('type') not in FORWARDED_RESULTS:
        return None
    visible = {key: result.get(key) for key in VISIBLE_KEYS}
    if visible['type'] == 'run.failed':
        failure = visible['data']
        visible['data'] = {key: failure[key] for key in VISIBLE_FAILURE_KEYS if key in failure}
    return {'kind': 'result', 'data': copy.deepcopy(visible)}


class WorkbenchRunService:
    """Starts and cancels the runs of workbench tasks; one run per task at a time."""

    def __init__(self, ap: typing.Any):
        self.ap = ap
        self._tasks: dict[TaskKey, asyncio.Task] = {}

    async def send(
        self,
        employee: WorkbenchEmployee,
        task_uuid: str,
        bot_uuid: str,
        text: str,
        on_start: typing.Callable[[], typing.Awaitable[None]],
    ) -> WorkbenchRun:
        """Start the run that answers one message of a task; ``on_start`` is awaited as it begins."""
        workspace_uuid = employee.workspace_uuid
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            prepared = await self._prepare(employee, bot_uuid, task_uuid, text)

        key = (workspace_uuid, employee.user_id, task_uuid)
        # Checked and claimed with no await in between, so two sends cannot both pass.
        if key in self._tasks:
            raise WorkbenchError(409, 'task_busy', 'this task is still answering the previous message')
        frames: asyncio.Queue = asyncio.Queue()
        task = asyncio.create_task(self._execute(workspace_uuid, prepared, frames, on_start))
        self._tasks[key] = task
        task.add_done_callback(lambda _: self._tasks.pop(key, None))
        return WorkbenchRun(key=key, frames=frames, task=task)

    def cancel(self, workspace_uuid: str, user_id: str, task_uuid: str) -> bool:
        """Stop the run a task is answering with; False if it is not running one."""
        task = self._tasks.get((workspace_uuid, user_id, task_uuid))
        if task is None:
            return False
        task.cancel()
        return True

    async def _prepare(self, employee: WorkbenchEmployee, bot_uuid: str, task_uuid: str, text: str) -> _Prepared:
        # The same context the bot's own runs get, as the bot manager builds it.
        binding = await self.ap.workspace_service.get_execution_binding(employee.workspace_uuid)
        context = ExecutionContext(
            instance_uuid=binding.instance_uuid,
            workspace_uuid=binding.workspace_uuid,
            placement_generation=binding.placement_generation,
            bot_uuid=bot_uuid,
            query_uuid=str(uuid.uuid4()),
            trigger_principal=PrincipalContext(PrincipalType.SYSTEM),
        )
        bot = await self.ap.bot_service.get_bot(context, bot_uuid)
        if bot is None:
            # Deleting a bot deletes its tasks.
            raise WorkbenchError(404, 'task_not_found', 'no task with this uuid')
        event = build_event(employee, bot_uuid, task_uuid, text)
        route = self._route(bot, employee.user_id, task_uuid)
        adapter = WorkbenchCaller(
            config={}, logger=_QuietLogger(), user_id=employee.user_id, user_name=employee.user_name
        )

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

    async def _execute(
        self,
        workspace_uuid: str,
        prepared: _Prepared,
        frames: asyncio.Queue,
        on_start: typing.Callable[[], typing.Awaitable[None]],
    ) -> None:
        run_ids: list[str] = []

        async def observe(result: dict) -> None:
            if result.get('run_id') and not run_ids:
                run_ids.append(str(result['run_id']))
            frame = visible_frame(result)
            if frame is not None:
                frames.put_nowait(frame)

        adapter_context = {**prepared.adapter_context, '_result_observer': observe}
        try:
            # The stream outlives the request, so the run binds its Workspace itself.
            async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
                await on_start()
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
            frames.put_nowait(dict(CANCELLED_FRAME))
            raise
        except Exception as exc:
            # Runner errors are recorded with the run. The employee sees only a code, so log the rest.
            if not isinstance(exc, (ApplicationAPIException, RunnerError)):
                self.ap.logger.exception('Workbench run failed')
            code, message = _failure(exc)
            frames.put_nowait({'kind': 'error', 'code': code, 'msg': message})


__all__ = [
    'CANCELLED_FRAME',
    'WorkbenchCaller',
    'WorkbenchError',
    'WorkbenchRun',
    'WorkbenchRunService',
    'build_event',
    'conversation_id',
    'visible_frame',
]
