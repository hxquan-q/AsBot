"""Run channel of the employee workbench (dev-docs/digital-employee/workbench.md)."""

from __future__ import annotations

import asyncio
import contextlib
import json
import pathlib
import time
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import jwt
import pytest
import quart
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError
from langbot_plugin.api.entities.builtin.runner.trigger import AgentTrigger

from langbot.pkg.agent.runner.errors import RunnerExecutionError
from langbot.pkg.agent.runner.host_models import AgentBinding, BindingScope, DeliveryPolicy
from langbot.pkg.api.context import ExecutionContext
from langbot.pkg.api.http.controller.groups.workbench import WorkbenchRouterGroup
from langbot.pkg.api.http.service import workbench_run
from langbot.pkg.api.http.service.workbench_run import WorkbenchCaller, WorkbenchError, WorkbenchRunService
from langbot.pkg.platform.adapters.bizsystem.adapter import BizSystemAdapter
from langbot.pkg.platform.adapters.bizsystem.types import Caller

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
HOST = str(uuid.uuid4())
TARGET = str(uuid.uuid4())
EMPLOYEE = 'E0001'

_KEY = rsa.generate_private_key(public_exponent=65537, key_size=2048)
PRIVATE_PEM = _KEY.private_bytes(
    serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
).decode()
PUBLIC_PEM = (
    _KEY.public_key().public_bytes(serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo).decode()
)
CONFIG = {'jwt_public_key': PUBLIC_PEM}

# Streams recorded from a dev stack, with every identity replaced by a made-up one.
RECORDED = pathlib.Path(__file__).parents[2] / 'fixtures' / 'workbench'

AGENT = {
    'uuid': str(uuid.uuid4()),
    'kind': 'agent',
    'config': {'runner': {'id': 'runner-1'}, 'runner_config': {'runner-1': {}}},
}


def token(user_id: str = EMPLOYEE, name: str = 'Test Employee') -> str:
    return jwt.encode({'sub': user_id, 'name': name, 'exp': int(time.time()) + 600}, PRIVATE_PEM, algorithm='RS256')


def bearer(user_id: str = EMPLOYEE) -> str:
    return f'Bearer {token(user_id)}'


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
        'adapter_config': CONFIG,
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


def application(bot: dict | None = None, orchestrator: FakeOrchestrator | None = None, **assistant):
    adapter = BizSystemAdapter(CONFIG, workbench_run._QuietLogger())
    runtime = SimpleNamespace(
        enable=True,
        adapter=adapter,
        workspace_uuid=WORKSPACE,
        bot_entity=SimpleNamespace(uuid=HOST),
        execution_context=ExecutionContext(
            instance_uuid='instance', workspace_uuid=WORKSPACE, placement_generation=1, bot_uuid=HOST
        ),
    )
    return SimpleNamespace(
        platform_mgr=SimpleNamespace(resolve_public_bot=AsyncMock(return_value=runtime)),
        persistence_mgr=SimpleNamespace(tenant_scope=lambda workspace_uuid: contextlib.nullcontext()),
        bot_service=SimpleNamespace(
            register_bizsystem_employee=AsyncMock(),
            is_bizsystem_employee_assigned=AsyncMock(return_value=False),
            get_bot=AsyncMock(return_value=bot if bot is not None else target_bot()),
        ),
        bizsystem_assistant_service=SimpleNamespace(
            assistant_bot_uuid=AsyncMock(return_value=assistant.get('assistant_bot')),
            check_quota=AsyncMock(return_value=assistant.get('denial')),
        ),
        agent_service=SimpleNamespace(get_agent=AsyncMock(return_value=AGENT)),
        pipeline_service=SimpleNamespace(get_pipeline=AsyncMock(return_value={'uuid': 'pipeline'})),
        agent_run_orchestrator=orchestrator or FakeOrchestrator(),
        logger=Mock(),
    )


def message(text: str = 'hello') -> dict:
    return {'host_bot_uuid': HOST, 'bot_uuid': TARGET, 'text': text}


async def frames_of(run) -> list[dict]:
    """Read a run to its end, as the stream does before it closes."""
    frames = []
    while not frames or frames[-1]['kind'] not in {'completed', 'error'}:
        frames.append(await asyncio.wait_for(run.frames.get(), timeout=5))
    with contextlib.suppress(asyncio.CancelledError):
        await run.task
    # The task's done callbacks run on the next loop step, before any next request is served.
    await asyncio.sleep(0)
    return frames


def test_event_is_a_private_chat_of_the_employee_in_the_task():
    task = str(uuid.uuid4())
    caller = Caller(user_id=EMPLOYEE, user_name='Test Employee', token='t')

    event = workbench_run.build_event(WORKSPACE, TARGET, caller, task, 'hello')
    other = workbench_run.build_event(
        WORKSPACE, TARGET, Caller(user_id='E0002', user_name='Other', token='t'), task, 'hello'
    )

    assert event.event_type == event.source_event_type == 'message.received'
    assert event.source == 'api' and event.delivery.surface == 'workbench'
    # Runners refuse a run whose trigger source they do not know.
    AgentTrigger(type=event.event_type, source=event.source)
    assert event.bot_id == TARGET and event.workspace_id == WORKSPACE
    assert event.conversation_id == f'person_wb_{EMPLOYEE}_{task}'
    assert event.delivery.reply_target == {'target_type': 'person', 'target_id': f'wb_{EMPLOYEE}_{task}'}
    assert event.delivery.platform_capabilities == {'supported_apis': []}
    assert event.actor.actor_id == EMPLOYEE
    assert event.event_id.startswith(f'wb:{task}:')
    # The same task id under another employee is another conversation.
    assert other.conversation_id != event.conversation_id


@pytest.mark.asyncio
async def test_caller_sends_nothing_and_vouches_for_the_employee():
    caller = Caller(user_id=EMPLOYEE, user_name='Test Employee', token='secret-token')
    adapter = WorkbenchCaller(config={}, logger=workbench_run._QuietLogger(), caller=caller)

    assert adapter.get_supported_apis() == []
    assert adapter.get_caller_identity(None) == {
        'user_id': EMPLOYEE,
        'user_name': 'Test Employee',
        'token': 'secret-token',
    }
    assert 'secret-token' not in repr(adapter) and 'secret-token' not in json.dumps(adapter.model_dump(mode='json'))
    with pytest.raises(NotSupportedError):
        await adapter.send_message('person', 'x', platform_message.MessageChain([]))


@pytest.mark.asyncio
async def test_agent_route_runs_as_an_entry_query_without_platform_delivery():
    orchestrator = FakeOrchestrator()
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())

    frames = await frames_of(await service.send(bearer(), task, message('first')))
    await frames_of(await service.send(bearer(), task, message('second')))

    assert [frame['kind'] for frame in frames] == ['result', 'result', 'completed']
    assert [frame['data']['type'] for frame in frames[:2]] == ['message.delta', 'run.completed']
    assert frames[-1]['data'] == {'run_id': 'run-1'}

    (event, binding, bound_plugins, context), (_, second_binding, _, _) = orchestrator.calls
    query = context['_entry_query']
    assert '_query' not in context and '_host_writes_transcript' not in context
    assert context['_execution_context'].bot_uuid == TARGET and context['_execution_context'].query_uuid
    assert isinstance(query.adapter, WorkbenchCaller)
    assert query.adapter.get_caller_identity(query.message_event)['user_id'] == EMPLOYEE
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

    run = await service.send(bearer(), task, message())
    with pytest.raises(WorkbenchError) as busy:
        await service.send(bearer(), task, message())
    # Another task, or another employee's task with the same id, runs at once.
    others = [
        await service.send(bearer(), str(uuid.uuid4()), message()),
        await service.send(bearer('E0002'), task, message()),
    ]
    orchestrator.release.set()
    for started in [run, *others]:
        await frames_of(started)

    assert busy.value.status == 409 and busy.value.code == 'task_busy'
    assert service._tasks == {}
    await frames_of(await service.send(bearer(), task, message()))


@pytest.mark.asyncio
async def test_cancel_stops_the_run_of_the_task():
    orchestrator = FakeOrchestrator(hold=True)
    service = WorkbenchRunService(application(orchestrator=orchestrator))
    task = str(uuid.uuid4())
    run = await service.send(bearer(), task, message())
    await asyncio.sleep(0)

    assert await service.cancel(bearer('E0002'), task, {'host_bot_uuid': HOST}) is False
    assert await service.cancel(bearer(), task, {'host_bot_uuid': HOST}) is True
    frames = await frames_of(run)

    assert frames[-1] == {'kind': 'error', 'code': 'cancelled', 'msg': 'the run was cancelled'}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('authorization', 'payload', 'status', 'code'),
    [
        (None, message(), 401, 'unauthorized'),
        ('Bearer not-a-token', message(), 401, 'unauthorized'),
        ('valid', {**message(), 'text': '  '}, 400, 'bad_request'),
        ('valid', {**message(), 'host_bot_uuid': ''}, 404, 'host_not_found'),
    ],
    ids=['no-token', 'bad-token', 'blank-text', 'no-host'],
)
async def test_requests_are_checked_before_anything_runs(authorization, payload, status, code):
    authorization = bearer() if authorization == 'valid' else authorization
    ap = application()
    with pytest.raises(WorkbenchError) as error:
        await WorkbenchRunService(ap).send(authorization, str(uuid.uuid4()), payload)

    assert (error.value.status, error.value.code) == (status, code)
    assert ap.agent_run_orchestrator.calls == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'bot',
    [
        target_bot(adapter='wechat'),
        target_bot(enable=False),
        target_bot(adapter_config={'jwt_public_key': PUBLIC_PEM, 'employee_access': 'assigned'}),
    ],
    ids=['not-bizsystem', 'disabled', 'not-assigned'],
)
async def test_bots_that_do_not_answer_the_employee_are_refused(bot):
    ap = application(bot=bot)
    with pytest.raises(WorkbenchError) as error:
        await WorkbenchRunService(ap).send(bearer(), str(uuid.uuid4()), message())

    assert (error.value.status, error.value.code) == (403, 'not_assigned')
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
    ap = application(bot=assistant, orchestrator=orchestrator, assistant_bot=TARGET)

    await frames_of(await WorkbenchRunService(ap).send(bearer(), str(uuid.uuid4()), message()))

    _, binding, bound_plugins, context = orchestrator.calls[0]
    assert built[0].pipeline_uuid == 'pipeline-1' and context['_execution_context'] is built[0]
    assert context['query_id'] == 7 and isinstance(context['_query'].adapter, WorkbenchCaller)
    assert binding.delivery_policy.enable_reply is False and bound_plugins == ['plugin-1']
    ap.bizsystem_assistant_service.check_quota.assert_awaited_once()


@pytest.mark.asyncio
async def test_assistant_out_of_quota_does_not_run():
    ap = application(bot=target_bot('pipeline', 'pipeline-1'), assistant_bot=TARGET, denial={'reason': 'exhausted'})
    with pytest.raises(WorkbenchError) as error:
        await WorkbenchRunService(ap).send(bearer(), str(uuid.uuid4()), message())

    assert (error.value.status, error.value.code) == (429, 'assistant_monthly_tokens_exhausted')
    assert ap.agent_run_orchestrator.calls == []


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
    frames = await frames_of(await WorkbenchRunService(ap).send(bearer(), str(uuid.uuid4()), message()))

    assert frames[-1]['kind'] == 'error' and frames[-1]['code'] == code
    assert not any(leak in json.dumps(frames) for leak in leaks)
    if failure == 'runner':
        assert frames[0]['data']['data'] == {'code': code, 'retryable': True}
    assert ap.logger.exception.called is logged


@pytest.mark.parametrize('name', ['agent_run', 'cancelled_run', 'failed_run'])
def test_recorded_streams_hold_only_what_the_channel_forwards(name):
    lines = (RECORDED / f'{name}.ndjson').read_text(encoding='utf-8').splitlines()
    *results, last = [json.loads(line) for line in lines]

    assert results and all(frame['kind'] == 'result' for frame in results)
    assert {frame['data']['type'] for frame in results} <= workbench_run.FORWARDED_RESULTS
    assert all(set(frame['data']) <= set(workbench_run.VISIBLE_KEYS) for frame in results)
    failures = [frame['data']['data'] for frame in results if frame['data']['type'] == 'run.failed']
    assert all(set(failure) <= set(workbench_run.VISIBLE_FAILURE_KEYS) for failure in failures)
    assert last['kind'] in {'completed', 'error'}


@pytest.mark.asyncio
async def test_route_streams_ndjson_and_maps_errors():
    ap = application()
    router = WorkbenchRouterGroup(ap, quart.Quart(__name__))
    await router.initialize()
    client = router.quart_app.test_client()
    task = str(uuid.uuid4())

    response = await client.post(
        f'/api/v1/workbench/tasks/{task}/messages', json=message(), headers={'Authorization': bearer()}
    )
    lines = [json.loads(line) for line in (await response.get_data(as_text=True)).splitlines() if line]
    refused = await client.post(f'/api/v1/workbench/tasks/{task}/messages', json=message())

    assert response.status_code == 200
    assert response.headers['Content-Type'].startswith('application/x-ndjson')
    assert lines[-1] == {'kind': 'completed', 'data': {'run_id': 'run-1'}}
    assert refused.status_code == 401 and (await refused.get_json())['code'] == 'unauthorized'
