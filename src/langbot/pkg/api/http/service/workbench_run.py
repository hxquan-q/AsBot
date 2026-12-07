"""Run channel of the employee workbench.

An employee works in tasks. Every message they send in a task starts one run of the task's bot,
on that bot's own ``message.received`` route. The run's frames go to every stream subscribed to
it: the request that sent the message first, then any stream that attaches later. A run outlives
its streams; only cancelling it stops it. Nothing goes through a messaging platform: the run sees
a caller adapter that supports no platform API and names the employee without vouching for them,
since a workbench account carries no business system identity.
"""

from __future__ import annotations

import asyncio
import base64
import collections
import contextlib
import copy
import dataclasses
import mimetypes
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
from ....platform import botmgr  # module import: botmgr imports the HTTP controllers, which import this module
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
TOKENS_EXHAUSTED = (429, 'workbench_monthly_tokens_exhausted', "this month's tokens for the bot are used up")
# Capabilities show at most this many characters of a description.
MAX_DESCRIPTION_LENGTH = 300
# Tool sources whose tools are grouped by the MCP server or plugin providing them.
GROUPED_SOURCES = frozenset({'mcp', 'plugin'})
# The artifact reference kind by which a task holds the files its runs exported.
ARTIFACT_HOLDER = 'workbench_task'
CANCELLED_FRAME = {'kind': 'error', 'code': 'cancelled', 'msg': 'the run was cancelled'}
IDLE_FRAME = {'kind': 'idle'}
# A stream ends after one of these.
FINAL_KINDS = frozenset({'completed', 'error', 'idle'})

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


@dataclasses.dataclass(eq=False)
class WorkbenchRun:
    """A run in progress. Each subscribed stream gets every frame from its subscription on."""

    key: TaskKey
    task: asyncio.Task | None = None
    # The ledger's id of the run, known from the run's first event.
    run_id: str | None = None
    subscribers: list[asyncio.Queue] = dataclasses.field(default_factory=list)

    def subscribe(self) -> asyncio.Queue:
        frames: asyncio.Queue = asyncio.Queue()
        self.subscribers.append(frames)
        return frames

    def unsubscribe(self, frames: asyncio.Queue) -> None:
        if frames in self.subscribers:
            self.subscribers.remove(frames)

    def publish(self, frame: dict) -> None:
        for frames in self.subscribers:
            frames.put_nowait(frame)


class WorkbenchStream:
    """What one stream reads: frames replayed from the run ledger, then the run's live frames.

    A live result frame at or below ``after`` is one the stream already gave, from the replay or
    before the client reconnected, so it is skipped. When the client follows the run ``follows``
    names and a live frame shows the run is another one, the stream ends with ``idle`` instead.
    Closing the stream leaves the run going.
    """

    def __init__(
        self,
        run: WorkbenchRun | None,
        frames: asyncio.Queue,
        replay: typing.Iterable[dict] = (),
        after: int | None = None,
        follows: str | None = None,
    ):
        self._run = run
        self._frames = frames
        self._replay = collections.deque(replay)
        self._after = after
        self._follows = follows

    @classmethod
    def idle(cls) -> WorkbenchStream:
        """The stream of a task with no run in progress: one ``idle`` frame."""
        frames: asyncio.Queue = asyncio.Queue()
        frames.put_nowait(dict(IDLE_FRAME))
        return cls(None, frames)

    async def next(self) -> dict:
        if self._replay:
            return self._replay.popleft()
        while True:
            frame = await self._frames.get()
            # A run takes its id from its first event, after the ledger has its turn, and before
            # its first frame; a run that ends with no id is over. Either way the history the
            # client reads next shows where this run stands.
            if self._follows and self._run.run_id != self._follows:
                return dict(IDLE_FRAME)
            sequence = frame['data'].get('sequence') if frame['kind'] == 'result' else None
            if isinstance(sequence, int) and self._after is not None and sequence <= self._after:
                continue
            return frame

    def close(self) -> None:
        if self._run is not None:
            self._run.unsubscribe(self._frames)


@dataclasses.dataclass(frozen=True)
class WorkbenchFile:
    """A file the employee sent with a message; it goes with that message's run only."""

    name: str
    # The type the browser gave, if any.
    content_type: str | None
    content: bytes

    @property
    def mime_type(self) -> str:
        """The type the browser gave, else the one the name suggests, else ``application/octet-stream``.

        Browsers send ``application/octet-stream`` for a file whose type they do not know.
        """
        given = (self.content_type or '').split(';')[0].strip()
        if given and given != 'application/octet-stream':
            return given
        return mimetypes.guess_type(self.name)[0] or 'application/octet-stream'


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


def workbench_token_limit(config: dict) -> int:
    """Tokens each employee may use on a digital employee per month; 0 means no limit."""
    value = config.get('workbench_monthly_tokens')
    return value if type(value) is int and value > 0 else 0


def _message_event(
    user_id: str, chat_id: str, bot_uuid: str, chain: list[platform_message.MessageComponent]
) -> platform_events.MessageReceivedEvent:
    """The platform event a message in the task's private chat would be."""
    return platform_events.MessageReceivedEvent(
        message_chain=platform_message.MessageChain(chain),
        sender=platform_entities.User(id=user_id),
        chat_type=platform_entities.ChatType.PRIVATE,
        chat_id=chat_id,
        timestamp=time.time(),
        bot_uuid=bot_uuid,
    )


def _agent_input(
    employee: WorkbenchEmployee, bot_uuid: str, task_uuid: str, text: str, files: typing.Sequence[WorkbenchFile]
) -> AgentInput:
    """The run input of a message, built as for a platform message with the same text and files.

    Images become ``Image`` components and other files ``File`` components after the text, so the
    input has the attachment markers and the attachments a platform message has. An image
    component has no name or size, so the attachments take both from the file.
    """
    chain: list[platform_message.MessageComponent] = [platform_message.Plain(text=text)] if text else []
    for file in files:
        data_url = f'data:{file.mime_type};base64,{base64.b64encode(file.content).decode("ascii")}'
        if file.mime_type.startswith('image/'):
            chain.append(platform_message.Image(base64=data_url))
        else:
            chain.append(platform_message.File(name=file.name, size=len(file.content), base64=data_url))
    event = _message_event(employee.user_id, launcher_id(employee.user_id, task_uuid), bot_uuid, chain)
    result = botmgr.RuntimeBot._build_agent_input(event)
    for attachment, file in zip(result.attachments, files):
        attachment.name = file.name
        attachment.size = len(file.content)
    return result


def build_event(
    employee: WorkbenchEmployee,
    bot_uuid: str,
    task_uuid: str,
    text: str,
    files: typing.Sequence[WorkbenchFile] = (),
) -> AgentEventEnvelope:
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
        input=_agent_input(employee, bot_uuid, task_uuid, text, files),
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
    if isinstance(exc, WorkbenchError):
        return exc.code, exc.message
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


def _unprepared(exc: RunnerError | ValueError) -> WorkbenchError:
    """The refusal of a run the bot cannot start, such as a Pipeline without a Runner."""
    code, message = _failure(exc)
    return WorkbenchError(422, code, message)


def _short(text: str | None) -> str:
    return (text or '')[:MAX_DESCRIPTION_LENGTH]


def capability_lists(resources: dict, catalog: typing.Iterable[dict]) -> dict:
    """What an employee sees of a run's resources: names and descriptions, never schemas or ids.

    A MCP or plugin tool is grouped by the ``source_name`` of its catalog entry, matched by name,
    source and ``source_id`` so same-named tools of two servers stay apart. An entry without a
    ``source_id`` (the MCP resource tools) belongs to no server, so its group is empty.
    """
    groups = {
        (item['name'], item['source'], item.get('source_id') or None): item['source_name']
        if item.get('source_id')
        else ''
        for item in catalog
    }
    tools = [
        {
            'name': tool['tool_name'],
            'description': _short(tool['description']),
            'source': tool['source'],
            'group': groups.get((tool['tool_name'], tool['source'], tool.get('source_id') or None), '')
            if tool['source'] in GROUPED_SOURCES
            else '',
        }
        for tool in resources['tools']
    ]
    skills = [
        {
            'name': skill['skill_name'],
            'display_name': skill['display_name'],
            'description': _short(skill['description']),
        }
        for skill in resources['skills']
    ]
    return {
        'skills': sorted(skills, key=lambda skill: skill['name']),
        'knowledge_bases': sorted(
            ({'name': kb['kb_name']} for kb in resources['knowledge_bases']), key=lambda kb: kb['name']
        ),
        'tools': sorted(tools, key=lambda tool: (tool['source'], tool['group'], tool['name'])),
    }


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


def artifact_item(artifact: dict, run_id: str) -> dict:
    """What the workbench shows of one file a task holds: the artifact frame and list entry."""
    return {
        'artifact_id': artifact['id'],
        'name': artifact['name'],
        'mime_type': artifact['mime_type'],
        'size': artifact['size'],
        'run_id': run_id,
        'created_at': artifact['created_at'],
    }


class WorkbenchRunService:
    """Starts, cancels and streams the runs of workbench tasks; one run per task at a time."""

    def __init__(self, ap: typing.Any):
        self.ap = ap
        self._runs: dict[TaskKey, WorkbenchRun] = {}

    async def send(
        self,
        employee: WorkbenchEmployee,
        task_uuid: str,
        bot_uuid: str,
        text: str,
        on_start: typing.Callable[[], typing.Awaitable[None]],
        *files: WorkbenchFile,
    ) -> WorkbenchStream:
        """Start the run that answers one message of a task, with the caller as its first stream.

        ``on_start`` is awaited as the run begins. ``files`` go with the message.
        """
        workspace_uuid = employee.workspace_uuid
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            try:
                prepared = await self._prepare(employee, bot_uuid, task_uuid, text, files)
            except (RunnerError, ValueError) as exc:
                raise _unprepared(exc) from exc

        key = (workspace_uuid, employee.user_id, task_uuid)
        # Checked and claimed with no await in between, so two sends cannot both pass.
        if key in self._runs:
            raise WorkbenchError(409, 'task_busy', 'this task is still answering the previous message')
        run = WorkbenchRun(key=key)
        stream = WorkbenchStream(run, run.subscribe())
        run.task = asyncio.create_task(self._execute(workspace_uuid, prepared, run, on_start))
        self._runs[key] = run
        run.task.add_done_callback(lambda task: self._settle(run, task))
        return stream

    async def capabilities(self, employee: WorkbenchEmployee, bot_uuid: str) -> dict:
        """The skills, knowledge bases and tools the next run of the bot gets, as a message would start it.

        Nothing runs and nothing is written; the token limits are not checked.
        """
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            orchestrator = self.ap.agent_run_orchestrator
            try:
                prepared = await self._prepare(employee, bot_uuid, str(uuid.uuid4()), '', (), admit=False)
                context = prepared.adapter_context['_execution_context']
                descriptor = await orchestrator.registry.get(
                    context, prepared.binding.runner_id, prepared.bound_plugins
                )
                # Bound by a Pipeline route whose Runner uses Host tools, as the run gets it.
                catalog = getattr(prepared.adapter_context.get('_query'), '_host_tool_catalog', None)
                resources = await orchestrator.resource_builder.build_resources_from_binding(
                    execution_context=context,
                    event=prepared.event,
                    binding=prepared.binding,
                    descriptor=descriptor,
                    tool_catalog=catalog,
                )
                if catalog is None and any(tool['source'] in GROUPED_SOURCES for tool in resources['tools']):
                    # The builder resolved the catalog itself; it names the server or plugin of each tool.
                    catalog = await self.ap.tool_mgr.get_resolved_tool_catalog(
                        context,
                        prepared.bound_plugins,
                        None,
                        include_skill_authoring=True,
                        include_mcp_resource_tools=True,
                    )
            except (RunnerError, ValueError) as exc:
                raise _unprepared(exc) from exc
        return capability_lists(resources, catalog or ())

    def cancel(self, workspace_uuid: str, user_id: str, task_uuid: str) -> bool:
        """Stop the run a task is answering with; False if it is not running one."""
        run = self._runs.get((workspace_uuid, user_id, task_uuid))
        if run is None:
            return False
        run.task.cancel()
        return True

    def current(self, workspace_uuid: str, user_id: str, task_uuid: str) -> WorkbenchRun | None:
        """The run a task is answering with, or None if it is not running one."""
        return self._runs.get((workspace_uuid, user_id, task_uuid))

    def running_run_ids(self, workspace_uuid: str) -> list[str]:
        """The run ids of the Workspace's runs in progress in this process."""
        return [run.run_id for key, run in self._runs.items() if key[0] == workspace_uuid and run.run_id is not None]

    def _settle(self, run: WorkbenchRun, task: asyncio.Task) -> None:
        """End the run: its last frame goes out in the same step that frees the task.

        A stream that subscribes before this gets the last frame; one that comes after finds no run.
        """
        if self._runs.get(run.key) is run:
            del self._runs[run.key]
        # A run cancelled before its first step never reaches its own handler.
        run.publish(dict(CANCELLED_FRAME) if task.cancelled() else task.result())

    async def _prepare(
        self,
        employee: WorkbenchEmployee,
        bot_uuid: str,
        task_uuid: str,
        text: str,
        files: typing.Sequence[WorkbenchFile],
        admit: bool = True,
    ) -> _Prepared:
        """The run a message would start; ``admit`` also checks the token limits that refuse it."""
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
        # With its adapter config, which holds the token limit; it stays in this process.
        bot = await self.ap.bot_service.get_bot(context, bot_uuid, include_secret=True)
        if bot is None:
            # Deleting a bot deletes its tasks.
            raise WorkbenchError(404, 'task_not_found', 'no task with this uuid')
        # Checked before the run, so the run that crosses the limit still completes.
        limit = workbench_token_limit(bot['adapter_config'])
        if admit and limit and await self.ap.workbench_usage_service.used_tokens(employee, bot_uuid) >= limit:
            raise WorkbenchError(*TOKENS_EXHAUSTED)
        event = build_event(employee, bot_uuid, task_uuid, text, files)
        route = self._route(bot, employee.user_id, task_uuid)
        adapter = WorkbenchCaller(
            config={}, logger=_QuietLogger(), user_id=employee.user_id, user_name=employee.user_name
        )

        if route['target_type'] == 'agent':
            agent = await self.ap.agent_service.get_agent(context, route['target_uuid'])
            binding = (
                botmgr.RuntimeBot._agent_product_to_binding(agent, route, EVENT_TYPE, bot_uuid)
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
        denial = await self.ap.bizsystem_assistant_service.check_quota(context, pipeline_uuid) if admit else None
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
        probe = _message_event(user_id, launcher_id(user_id, task_uuid), bot['uuid'], [])
        bindings = botmgr.RuntimeBot._get_event_bindings_from_value(bot.get('event_bindings'))
        selected, _ = botmgr.RuntimeBot._evaluate_eba_event_bindings(bindings, probe, EVENT_TYPE)
        if not selected or selected.get('target_type') not in {'agent', 'pipeline'}:
            raise WorkbenchError(422, 'no_route', 'the bot routes no Agent or Pipeline for messages')
        return selected

    async def _execute(
        self,
        workspace_uuid: str,
        prepared: _Prepared,
        run: WorkbenchRun,
        on_start: typing.Callable[[], typing.Awaitable[None]],
    ) -> dict:
        """Run to the end and return the last frame; ``_settle`` sends it."""

        async def observe(result: dict) -> None:
            if result.get('run_id') and run.run_id is None:
                run.run_id = str(result['run_id'])
            frame = visible_frame(result)
            if frame is not None:
                run.publish(frame)
            if result.get('type') == 'tool.call.completed' and run.run_id is not None:
                # Keep the files a tool exported before the run end expires them; the task holds them.
                retained = await self.ap.artifact_service.retain_run_outputs(
                    prepared.adapter_context['_execution_context'],
                    run.run_id,
                    holder_type=ARTIFACT_HOLDER,
                    holder_id=run.key[2],
                )
                for artifact in retained:
                    run.publish({'kind': 'artifact', 'data': artifact_item(artifact, run.run_id)})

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
            return {'kind': 'completed', 'data': {'run_id': run.run_id}}
        except Exception as exc:
            # Runner errors are recorded with the run. The employee sees only a code, so log the rest.
            if not isinstance(exc, (ApplicationAPIException, RunnerError, WorkbenchError)):
                self.ap.logger.exception('Workbench run failed')
            code, message = _failure(exc)
            return {'kind': 'error', 'code': code, 'msg': message}


__all__ = [
    'ARTIFACT_HOLDER',
    'CANCELLED_FRAME',
    'FINAL_KINDS',
    'IDLE_FRAME',
    'WorkbenchCaller',
    'WorkbenchError',
    'WorkbenchFile',
    'WorkbenchRun',
    'WorkbenchRunService',
    'WorkbenchStream',
    'artifact_item',
    'build_event',
    'conversation_id',
    'visible_frame',
]
