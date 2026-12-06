"""Run channel of the employee workbench (dev-docs/digital-employee/workbench.md)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import pathlib
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError
from langbot_plugin.api.entities.builtin.runner.trigger import AgentTrigger

from langbot.pkg.agent.runner.errors import RunnerExecutionError
from langbot.pkg.agent.runner.host_models import AgentBinding, BindingScope, DeliveryPolicy
from langbot.pkg.api.http.service import workbench_run
from langbot.pkg.api.http.service.workbench_run import WorkbenchCaller, WorkbenchError, WorkbenchRunService

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
TARGET = str(uuid.uuid4())
EMPLOYEE = 'demo-0001'

# Streams recorded from a dev stack, with every identity replaced by a made-up one.
RECORDED = pathlib.Path(__file__).parents[2] / 'fixtures' / 'workbench'

AGENT = {
    'uuid': str(uuid.uuid4()),
    'kind': 'agent',
    'config': {'runner': {'id': 'runner-1'}, 'runner_config': {'runner-1': {}}},
}


def employee(user_id: str = EMPLOYEE, user_name: str = '演示员工甲') -> SimpleNamespace:
    # Stands in for WorkbenchEmployee, which the account line provides.
    return SimpleNamespace(workspace_uuid=WORKSPACE, user_id=user_id, user_name=user_name)


def route(target_type: str, target_uuid: str) -> dict:
    return {
        'id': 'route-1',
        'event_pattern': 'message.received',
        'target_type': target_type,
        'target_uuid': target_uuid,
        'enabled': True,
        'priority': 0,
        'order': 0,
    }


def target_bot(target_type: str = 'agent', target_uuid: str = AGENT['uuid'], **extra) -> dict:
    return {
        'uuid': TARGET,
        'adapter': 'bizsystem',
        'enable': True,
        'adapter_config': {},
        'event_bindings': [route(target_type, target_uuid)],
        **extra,
    }


class FakeOrchestrator:
    """Records each run and reports a short answer, or waits for ``release`` first."""

    def __init__(self, hold: bool = False):
        self.calls: list[tuple] = []
        self.release = asyncio.Event()
        if not hold:
            self.release.set()

    async def run(self, event, binding, *, bound_plugins=None, adapter_context=None):
        self.calls.append((event, binding, bound_plugins, adapter_context))
        observe = adapter_context['_result_observer']
        await observe({'type': 'run.started', 'run_id': 'run-1', 'sequence': 0})
        await self.release.wait()
        await observe({'type': 'message.delta', 'run_id': 'run-1', 'sequence': 1, 'data': {'chunk': 'hi'}})
        await observe({'type': 'run.completed', 'run_id': 'run-1', 'sequence': 2, 'usage': {'total_tokens': 3}})
        yield None


def application(bot: dict | None = 'default', orchestrator: FakeOrchestrator | None = None, **assistant):
    binding = SimpleNamespace(instance_uuid='instance', workspace_uuid=WORKSPACE, placement_generation=1)
    return SimpleNamespace(
        persistence_mgr=SimpleNamespace(tenant_scope=lambda workspace_uuid: contextlib.nullcontext()),
        workspace_service=SimpleNamespace(get_execution_binding=AsyncMock(return_value=binding)),
        bot_service=SimpleNamespace(get_bot=AsyncMock(return_value=target_bot() if bot == 'default' else bot)),
        bizsystem_assistant_service=SimpleNamespace(check_quota=AsyncMock(return_value=assistant.get('denial'))),
        agent_service=SimpleNamespace(get_agent=AsyncMock(return_value=AGENT)),
        pipeline_service=SimpleNamespace(get_pipeline=AsyncMock(return_value={'uuid': 'pipeline'})),
        agent_run_orchestrator=orchestrator or FakeOrchestrator(),
        logger=Mock(),
    )


def nothing() -> AsyncMock:
    return AsyncMock(return_value=None)


async def send(service, task: str, text: str = 'hello', who=None, on_start=None):
    return await service.send(who or employee(), task, TARGET, text, on_start or nothing())


async def frames_of(stream) -> list[dict]:
    """Read a stream to its last frame, as the HTTP stream does before it closes."""
    frames = []
    while not frames or frames[-1]['kind'] not in workbench_run.FINAL_KINDS:
        frames.append(await asyncio.wait_for(stream.next(), timeout=5))
    stream.close()
    return frames


def test_event_is_a_private_chat_of_the_employee_in_the_task():
    task = str(uuid.uuid4())

    event = workbench_run.build_event(employee(), TARGET, task, 'hello')
    other = workbench_run.build_event(employee('demo-0002', '演示员工乙'), TARGET, task, 'hello')

    assert event.event_type == event.source_event_type == 'message.received'
    assert event.source == 'api' and event.delivery.surface == 'workbench'
    # Runners refuse a run whose trigger source they do not know.
    AgentTrigger(type=event.event_type, source=event.source)
    assert event.bot_id == TARGET and event.workspace_id == WORKSPACE
    assert event.conversation_id == f'person_wb_{EMPLOYEE}_{task}'
    assert event.delivery.reply_target == {'target_type': 'person', 'target_id': f'wb_{EMPLOYEE}_{task}'}
    assert event.delivery.platform_capabilities == {'supported_apis': []}
    assert (event.actor.actor_id, event.actor.actor_name) == (EMPLOYEE, '演示员工甲')
    assert event.event_id.startswith(f'wb:{task}:')
    # The same task id under another employee is another conversation.
    assert other.conversation_id != event.conversation_id


@pytest.mark.asyncio
async def test_caller_sends_nothing_and_vouches_for_no_one():
    adapter = WorkbenchCaller(config={}, logger=workbench_run._QuietLogger(), user_id=EMPLOYEE, user_name='演示员工甲')

    assert adapter.get_supported_apis() == []
    assert adapter.get_caller_identity(None) is None
    with pytest.raises(NotSupportedError):
        await adapter.send_message('person', 'x', platform_message.MessageChain([]))


@pytest.mark.asyncio
async def test_agent_route_runs_as_an_entry_query_without_platform_delivery():
    orchestrator = FakeOrchestrator()
    ap = application(orchestrator=orchestrator)
    service = WorkbenchRunService(ap)
    task = str(uuid.uuid4())
    on_start = nothing()

    frames = await frames_of(await send(service, task, 'first', on_start=on_start))
    await frames_of(await send(service, task, 'second'))

    assert [frame['kind'] for frame in frames] == ['result', 'result', 'completed']
    assert [frame['data']['type'] for frame in frames[:2]] == ['message.delta', 'run.completed']
    assert frames[-1]['data'] == {'run_id': 'run-1'}
    on_start.assert_awaited_once()

    (event, binding, bound_plugins, context), (_, second_binding, _, _) = orchestrator.calls
    query = context['_entry_query']
    execution = context['_execution_context']
    assert '_query' not in context and '_host_writes_transcript' not in context
    # The bot's own run context, built from the Workspace's execution binding.
    ap.workspace_service.get_execution_binding.assert_awaited_with(WORKSPACE)
    assert (execution.instance_uuid, execution.workspace_uuid, execution.placement_generation) == (
        'instance',
        WORKSPACE,
        1,
    )
    assert execution.bot_uuid == TARGET and execution.query_uuid
    assert ap.bot_service.get_bot.await_args_list[0].args == (execution, TARGET)
    assert isinstance(query.adapter, WorkbenchCaller)
    assert query.adapter.get_caller_identity(query.message_event) is None
    assert query.launcher_id == f'wb_{EMPLOYEE}_{task}' and query.sender_id == EMPLOYEE
    assert binding.delivery_policy.enable_reply is False and binding.delivery_policy.enable_interactions is False
    # One binding id per bot route keeps the conversation's history across messages.
    assert binding.binding_id == second_binding.binding_id == f'bot:{TARGET}:route-1'
    assert bound_plugins is None and event.input.text == 'first'


@pytest.mark.asyncio
async def test_a_task_answers_one_message_at_a_time():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())

    run = await send(service, task)
    with pytest.raises(WorkbenchError) as busy:
        await send(service, task)
    # Another task, or another employee's task with the same id, runs at once.
    others = [
        await send(service, str(uuid.uuid4())),
        await send(service, task, who=employee('demo-0002', '演示员工乙')),
    ]
    orchestrator.release.set()
    for started in [run, *others]:
        await frames_of(started)

    assert busy.value.status == 409 and busy.value.code == 'task_busy'
    # The last frame goes out once the task is free, so the next message runs at once.
    assert service._runs == {}
    await frames_of(await send(service, task))


@pytest.mark.asyncio
async def test_closing_a_stream_leaves_the_run_going():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    first = await send(service, task)
    await asyncio.sleep(0)

    first.close()
    run = service.current(WORKSPACE, EMPLOYEE, task)
    assert run is not None and run.subscribers == []
    later = workbench_run.WorkbenchStream(run, run.subscribe())
    orchestrator.release.set()
    frames = await frames_of(later)

    assert [frame['kind'] for frame in frames] == ['result', 'result', 'completed']
    assert frames[-1]['data'] == {'run_id': 'run-1'}
    assert run.run_id == 'run-1' and service.current(WORKSPACE, EMPLOYEE, task) is None


@pytest.mark.asyncio
async def test_every_stream_of_a_run_gets_its_frames():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    first = await send(service, task)
    await asyncio.sleep(0)
    run = service.current(WORKSPACE, EMPLOYEE, task)
    second = workbench_run.WorkbenchStream(run, run.subscribe())

    orchestrator.release.set()
    first_frames, second_frames = await asyncio.gather(frames_of(first), frames_of(second))

    assert first_frames == second_frames
    assert [frame['kind'] for frame in first_frames] == ['result', 'result', 'completed']


class ExportingOrchestrator:
    """A run whose tools complete twice; the first exported a file."""

    async def run(self, event, binding, *, bound_plugins=None, adapter_context=None):
        observe = adapter_context['_result_observer']
        await observe({'type': 'run.started', 'run_id': 'run-1', 'sequence': 0})
        for sequence in (1, 2):
            await observe({'type': 'tool.call.completed', 'run_id': 'run-1', 'sequence': sequence, 'data': {}})
        await observe({'type': 'run.completed', 'run_id': 'run-1', 'sequence': 3})
        yield None


@pytest.mark.asyncio
async def test_a_task_keeps_the_files_its_tools_export_and_streams_each_once():
    ap = application(orchestrator=ExportingOrchestrator())
    exported = {
        'id': 'art_' + 'a' * 32,
        'name': 'demo-inspection.csv',
        'mime_type': 'text/csv',
        'size': 216,
        'digest': 'b' * 64,
        'created_at': '2026-12-06T09:00:05+00:00',
        'expires_at': None,
    }
    # The storage pins each output once, so a later tool finds nothing new.
    ap.artifact_service = SimpleNamespace(retain_run_outputs=AsyncMock(side_effect=[[exported], []]))
    service = WorkbenchRunService(ap)
    task = str(uuid.uuid4())

    frames = await frames_of(await send(service, task))

    assert [frame['kind'] for frame in frames] == ['result', 'artifact', 'result', 'result', 'completed']
    assert frames[1]['data'] == {
        'artifact_id': exported['id'],
        'name': 'demo-inspection.csv',
        'mime_type': 'text/csv',
        'size': 216,
        'run_id': 'run-1',
        'created_at': '2026-12-06T09:00:05+00:00',
    }
    first, second = ap.artifact_service.retain_run_outputs.await_args_list
    assert first == second
    context, run_id = first.args
    assert run_id == 'run-1' and first.kwargs == {'holder_type': 'workbench_task', 'holder_id': task}
    # The run's own trusted context, not one the employee supplies.
    assert (context.workspace_uuid, context.placement_generation, context.bot_uuid) == (WORKSPACE, 1, TARGET)


@pytest.mark.asyncio
async def test_a_stream_skips_live_frames_it_already_gave():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    await send(service, task)
    await asyncio.sleep(0)
    run = service.current(WORKSPACE, EMPLOYEE, task)
    replayed = workbench_run.visible_frame({'type': 'message.delta', 'run_id': 'run-1', 'sequence': 1})
    stream = workbench_run.WorkbenchStream(run, run.subscribe(), [replayed], after=1)

    orchestrator.release.set()
    frames = await frames_of(stream)

    assert [frame['data'].get('sequence') for frame in frames] == [1, 2, None]
    assert frames[0] is replayed


@pytest.mark.asyncio
async def test_a_stream_with_no_run_is_one_idle_frame():
    assert await frames_of(workbench_run.WorkbenchStream.idle()) == [workbench_run.IDLE_FRAME]


@pytest.mark.asyncio
async def test_a_run_cancelled_before_its_first_step_still_ends_its_streams():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    stream = await send(service, task)

    assert service.cancel(WORKSPACE, EMPLOYEE, task) is True
    assert await frames_of(stream) == [workbench_run.CANCELLED_FRAME]
    assert orchestrator.calls == [] and service.current(WORKSPACE, EMPLOYEE, task) is None


@pytest.mark.asyncio
async def test_cancel_stops_the_run_of_the_task():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    run = await send(service, task)
    await asyncio.sleep(0)

    assert service.cancel(WORKSPACE, 'demo-0002', task) is False
    assert service.cancel(WORKSPACE, EMPLOYEE, task) is True
    frames = await frames_of(run)

    assert frames[-1] == workbench_run.CANCELLED_FRAME


@pytest.mark.asyncio
async def test_a_bot_gone_since_the_task_was_read_is_a_missing_task():
    ap = application(bot=None)
    with pytest.raises(WorkbenchError) as error:
        await send(WorkbenchRunService(ap), str(uuid.uuid4()))

    assert (error.value.status, error.value.code) == (404, 'task_not_found')
    assert ap.agent_run_orchestrator.calls == []


@pytest.mark.asyncio
async def test_a_bot_without_a_message_route_does_not_run():
    ap = application(bot=target_bot(event_bindings=[]))
    with pytest.raises(WorkbenchError) as error:
        await send(WorkbenchRunService(ap), str(uuid.uuid4()))

    assert (error.value.status, error.value.code) == (422, 'no_route')
    assert ap.agent_run_orchestrator.calls == []


@pytest.mark.asyncio
async def test_own_assistant_runs_its_pipeline_within_its_quota(monkeypatch):
    built = []

    async def build_pipeline_query(ap, context, event, pipeline_uuid, pipeline):
        built.append(context)
        binding = AgentBinding(
            binding_id=f'pipeline:{pipeline_uuid}',
            scope=BindingScope(scope_type='bot', scope_id=TARGET),
            event_types=['message.received'],
            runner_id='runner-1',
            delivery_policy=DeliveryPolicy(enable_reply=True, enable_interactions=True),
            processor_type='pipeline',
        )
        return SimpleNamespace(query_id=7, adapter=None), binding, ['plugin-1']

    monkeypatch.setattr(workbench_run, 'build_pipeline_query', build_pipeline_query)
    assistant = target_bot('pipeline', 'pipeline-1', adapter='wechat', enable=False)
    orchestrator = FakeOrchestrator()
    ap = application(bot=assistant, orchestrator=orchestrator)

    await frames_of(await send(WorkbenchRunService(ap), str(uuid.uuid4())))

    _, binding, bound_plugins, context = orchestrator.calls[0]
    assert built[0].pipeline_uuid == 'pipeline-1' and context['_execution_context'] is built[0]
    assert context['query_id'] == 7 and isinstance(context['_query'].adapter, WorkbenchCaller)
    assert binding.delivery_policy.enable_reply is False and bound_plugins == ['plugin-1']
    ap.bizsystem_assistant_service.check_quota.assert_awaited_once()


@pytest.mark.asyncio
async def test_assistant_out_of_quota_does_not_run():
    ap = application(bot=target_bot('pipeline', 'pipeline-1'), denial={'reason': 'exhausted'})
    on_start = nothing()
    with pytest.raises(WorkbenchError) as error:
        await send(WorkbenchRunService(ap), str(uuid.uuid4()), on_start=on_start)

    assert (error.value.status, error.value.code) == (429, 'assistant_monthly_tokens_exhausted')
    assert ap.agent_run_orchestrator.calls == []
    on_start.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_task_gone_as_its_run_starts_ends_the_run_unanswered():
    ap = application()
    on_start = AsyncMock(side_effect=WorkbenchError(404, 'task_not_found', 'no task with this uuid'))
    frames = await frames_of(await send(WorkbenchRunService(ap), str(uuid.uuid4()), on_start=on_start))

    assert frames == [{'kind': 'error', 'code': 'task_not_found', 'msg': 'no task with this uuid'}]
    assert ap.agent_run_orchestrator.calls == []
    assert not ap.logger.exception.called


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('failure', 'code', 'logged'),
    [('runner', 'runner.llm_error', False), ('value', 'invalid_request', True), ('other', 'runner_error', True)],
)
async def test_run_failures_reach_the_employee_as_codes_only(failure, code, logged):
    # Made-up stand-ins for what a Runner or a config check may echo back.
    leaks = ('https://runner.example.com/v1', 'api_key=not-a-real-secret')
    detail = f'request to {leaks[0]} with {leaks[1]} failed'

    class Failing(FakeOrchestrator):
        async def run(self, event, binding, *, bound_plugins=None, adapter_context=None):
            if failure == 'runner':
                failed = {'error': detail, 'code': code, 'retryable': True}
                await adapter_context['_result_observer'](
                    {'type': 'run.failed', 'run_id': 'run-1', 'sequence': 1, 'data': failed}
                )
                raise RunnerExecutionError('runner-1', detail, retryable=True, error_code=code)
            raise ValueError(detail) if failure == 'value' else RuntimeError(detail)
            yield None

    ap = application(orchestrator=Failing())
    frames = await frames_of(await send(WorkbenchRunService(ap), str(uuid.uuid4())))

    assert frames[-1]['kind'] == 'error' and frames[-1]['code'] == code
    assert not any(leak in json.dumps(frames) for leak in leaks)
    if failure == 'runner':
        assert frames[0]['data']['data'] == {'code': code, 'retryable': True}
    assert ap.logger.exception.called is logged


def test_frames_carry_only_the_visible_keys():
    event = {
        'type': 'run.failed',
        'data': {'error': 'secret detail', 'code': 'runner.llm_error', 'retryable': False},
        'sequence': 4,
        'run_id': 'run-1',
        'status_reason': 'secret detail',
        'source': 'runner',
    }

    assert workbench_run.visible_frame(event) == {
        'kind': 'result',
        'data': {
            'type': 'run.failed',
            'data': {'code': 'runner.llm_error', 'retryable': False},
            'sequence': 4,
            'timestamp': None,
            'run_id': 'run-1',
            'usage': None,
        },
    }
    assert workbench_run.visible_frame({'type': 'run.started', 'run_id': 'run-1'}) is None


@pytest.mark.parametrize('name', ['agent_run', 'cancelled_run', 'failed_run', 'artifact_run'])
def test_recorded_streams_hold_only_what_the_channel_forwards(name):
    lines = (RECORDED / f'{name}.ndjson').read_text(encoding='utf-8').splitlines()
    *frames, last = [json.loads(line) for line in lines]
    results = [frame for frame in frames if frame['kind'] == 'result']
    artifacts = [frame['data'] for frame in frames if frame['kind'] == 'artifact']

    assert results and len(results) + len(artifacts) == len(frames)
    assert all(
        set(artifact) == {'artifact_id', 'name', 'mime_type', 'size', 'run_id', 'created_at'} for artifact in artifacts
    )
    assert {frame['data']['type'] for frame in results} <= workbench_run.FORWARDED_RESULTS
    assert all(set(frame['data']) <= set(workbench_run.VISIBLE_KEYS) for frame in results)
    failures = [frame['data']['data'] for frame in results if frame['data']['type'] == 'run.failed']
    assert all(set(failure) <= set(workbench_run.VISIBLE_FAILURE_KEYS) for failure in failures)
    assert last['kind'] in {'completed', 'error'}
