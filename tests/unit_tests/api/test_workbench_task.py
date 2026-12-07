"""Tasks of the employee workbench and their history (dev-docs/digital-employee/workbench.md)."""

from __future__ import annotations

import asyncio
import datetime
import hashlib
import json
import pathlib
import re
import typing
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
import quart
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.core import app as _app  # noqa: F401 - Load Core before the workbench modules, as the app does.
from langbot.pkg.api.application.operation_docs import get_operation_doc
from langbot.pkg.api.application.service_operations import operations
from langbot.pkg.api.context import PrincipalType
from langbot.pkg.api.http.authz import Permission
from langbot.pkg.api.http.controller.groups import workbench as workbench_routes
from langbot.pkg.api.http.controller.groups.workbench import WorkbenchRouterGroup
from langbot.pkg.api.http.service.workbench_run import (
    CANCELLED_FRAME,
    IDLE_FRAME,
    WorkbenchError,
    WorkbenchRun,
    WorkbenchStream,
    visible_frame,
)
from langbot.pkg.api.http.service.workbench_run import conversation_id as task_conversation
from langbot.pkg.api.http.service.workbench_task import MAX_TASKS, WorkbenchTaskService, history_frames
from langbot.pkg.api.http.service.workbench_usage import WorkbenchUsageService
from langbot.pkg.entity.persistence.agent_run import AgentRun, AgentRunEvent
from langbot.pkg.entity.persistence.artifact import Artifact, ArtifactReference
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import BizSystemDepartment, BizSystemEmployee
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.content import ContentObject
from langbot.pkg.entity.persistence.monitoring import MonitoringFeedback
from langbot.pkg.entity.persistence.transcript import Transcript
from langbot.pkg.entity.persistence.workbench import WorkbenchTask
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys
from langbot.pkg.persistence.mgr import PersistenceManager
from langbot.pkg.storage.artifacts import ArtifactService
from langbot.pkg.storage.content import ContentStore

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
BOT = str(uuid.uuid4())
OTHER_BOT = str(uuid.uuid4())
# Stand in for WorkbenchEmployee, which the account line provides.
EMPLOYEE = SimpleNamespace(workspace_uuid=WORKSPACE, user_id='demo-0001', user_name='演示员工甲')
COLLEAGUE = SimpleNamespace(workspace_uuid=WORKSPACE, user_id='demo-0002', user_name='演示员工乙')

# Streams recorded from a dev stack, with every identity replaced by a made-up one.
RECORDED = pathlib.Path(__file__).parents[2] / 'fixtures' / 'workbench'


# -- the workbench's merge of run events, ported from web/.../debug-execution.ts ----------------

THINK = re.compile(r'<think>([\s\S]*?)(?:</think>|\Z)', re.IGNORECASE)


def _or(value, fallback):
    """JavaScript's ``value ?? fallback``."""
    return fallback if value is None else value


def _truthy(value) -> bool:
    """JavaScript truthiness: every object and array is true."""
    return isinstance(value, (dict, list)) or bool(value)


def _positive(value) -> bool:
    """JavaScript's ``value > 0`` for the values a stream carries."""
    return isinstance(value, (int, float)) and value > 0


def content_text(content) -> str:
    if isinstance(content, str):
        return content
    if not isinstance(content, list):
        return ''
    return ''.join(
        part['text'] if isinstance(part, dict) and isinstance(part.get('text'), str) else '' for part in content
    )


def split_message(content: str, reasoning: str) -> dict:
    thoughts = []

    def take(match):
        thoughts.append(match.group(1))
        return ''

    text = THINK.sub(take, content)
    return {'kind': 'message', 'text': text.strip(), 'reasoning': (reasoning or '\n'.join(thoughts)).strip()}


def execution_steps(events: list[dict]) -> list[dict]:
    """The steps the workbench shows for a run's result events, as ``executionSteps`` builds them."""
    steps: list[dict] = []
    tools: dict[str, int] = {}
    active = None
    content = reasoning = visible_prefix = ''
    for event in events:
        data = _or(event.get('data'), {})
        kind = event.get('type')
        if kind in ('tool.call.started', 'tool.call.completed'):
            if active is not None and content:
                visible_prefix = content
            active = None
            content = reasoning = ''
            step_id = str(_or(data.get('tool_call_id'), f'{event.get("sequence")}:{len(steps)}'))
            index = tools.get(step_id)
            old = None if index is None else steps[index]
            step = {'kind': 'tool', 'id': step_id, 'name': str(_or(data.get('tool_name'), ''))}
            if kind == 'tool.call.started':
                step.update(parameters=data.get('parameters'), status='running')
            else:
                result = data.get('result')
                failed = _truthy(data.get('error')) or (
                    isinstance(result, dict) and (result.get('ok') is False or result.get('isError') is True)
                )
                step.update(
                    parameters=old.get('parameters') if old and old['kind'] == 'tool' else None,
                    result=result,
                    error=data.get('error'),
                    status='failed' if failed else 'completed',
                )
            if index is None:
                tools[step_id] = len(steps)
                steps.append(step)
            else:
                steps[index] = step
            continue
        if kind not in ('message.delta', 'message.completed', 'run.completed'):
            continue
        message = _or(data.get('chunk'), data.get('message'))
        # A chunk that is not an object has no fields to read.
        if not _truthy(message):
            continue
        message = message if isinstance(message, dict) else {}
        if message.get('role') and message.get('role') != 'assistant':
            continue
        next_content = content_text(message.get('content'))
        fields = _or(message.get('provider_specific_fields'), {})
        blocks = fields.get('thinking_blocks')
        next_reasoning = content_text(_or(fields.get('reasoning_content'), message.get('reasoning_content'))) or (
            '\n'.join(_or(block.get('thinking'), '') for block in blocks) if isinstance(blocks, list) else ''
        )
        sequence = message.get('msg_sequence')
        if kind == 'message.delta':
            if isinstance(message.get('all_content'), str):
                content = message['all_content']
            elif _positive(sequence):
                content = next_content
            else:
                content += next_content
            if isinstance(blocks, list) or _positive(sequence):
                reasoning = next_reasoning or reasoning
            else:
                reasoning += next_reasoning
        else:
            content = next_content
            reasoning = next_reasoning or reasoning
        visible = (
            content[len(visible_prefix) :]
            if kind == 'message.delta' and _positive(sequence) and visible_prefix and content.startswith(visible_prefix)
            else content
        )
        step = split_message(visible, reasoning)
        previous = steps[-1] if steps else None
        if (
            kind == 'run.completed'
            and active is None
            and previous is not None
            and previous['kind'] == 'message'
            and previous['text'] == step['text']
            and (not step['reasoning'] or previous['reasoning'] == step['reasoning'])
        ):
            continue
        if active is None:
            active = len(steps)
            steps.append(step)
        else:
            steps[active] = step
        if kind != 'message.delta':
            active = None
            content = reasoning = ''
    return steps


def merged(frames: list[dict]) -> list[dict]:
    return execution_steps([frame['data'] for frame in frames if frame['kind'] == 'result'])


def test_the_merge_shows_snapshots_tools_and_thoughts_as_the_workbench_does():
    def snapshot(sequence, text, msg_sequence):
        chunk = {'role': 'assistant', 'content': text, 'msg_sequence': msg_sequence}
        return {'type': 'message.delta', 'sequence': sequence, 'data': {'chunk': chunk}}

    events = [
        snapshot(1, '<think>想', 1),
        snapshot(2, '<think>想好了</think>先查', 2),
        {
            'type': 'tool.call.started',
            'sequence': 3,
            'data': {'tool_call_id': 't1', 'tool_name': 'lookup', 'parameters': {'q': 1}},
        },
        {'type': 'tool.call.completed', 'sequence': 4, 'data': {'tool_call_id': 't1', 'result': {'ok': False}}},
        # After a tool call a snapshot repeats the earlier turn, which is not shown again.
        snapshot(5, '<think>想好了</think>先查结果是三', 3),
        {'type': 'message.delta', 'sequence': 6, 'data': {'chunk': {'role': 'user', 'content': 'x'}}},
        {'type': 'message.completed', 'sequence': 7, 'data': {'message': {'role': 'assistant', 'content': '结果是三'}}},
        {'type': 'run.completed', 'sequence': 8, 'data': {'message': {'role': 'assistant', 'content': '结果是三'}}},
    ]

    assert execution_steps(events) == [
        {'kind': 'message', 'text': '先查', 'reasoning': '想好了'},
        {
            'kind': 'tool',
            'id': 't1',
            'name': '',
            'parameters': {'q': 1},
            'result': {'ok': False},
            'error': None,
            'status': 'failed',
        },
        {'kind': 'message', 'text': '结果是三', 'reasoning': ''},
    ]


# -- database and services ----------------------------------------------------------------------


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


class FakeRuns:
    """Stands in for the run channel: records what it is asked and finishes each run at once."""

    def __init__(self):
        self.sent: list[tuple] = []
        self.cancelled: list[tuple] = []
        # Runs a test puts in progress, by task, as the run channel keeps them.
        self.running: dict[tuple, WorkbenchRun] = {}

    async def send(self, employee, task_uuid, bot_uuid, text, on_start):
        self.sent.append((employee.user_id, task_uuid, bot_uuid, text))
        await on_start()
        frames: asyncio.Queue = asyncio.Queue()
        frames.put_nowait({'kind': 'completed', 'data': {'run_id': 'run-1'}})
        return WorkbenchStream(None, frames)

    def cancel(self, workspace_uuid, user_id, task_uuid):
        self.cancelled.append((workspace_uuid, user_id, task_uuid))
        return True

    def current(self, workspace_uuid, user_id, task_uuid):
        return self.running.get((workspace_uuid, user_id, task_uuid))

    def running_run_ids(self, workspace_uuid):
        return [run.run_id for key, run in self.running.items() if key[0] == workspace_uuid and run.run_id]


def bot_row(bot_uuid: str, name: str) -> dict:
    return {
        'uuid': bot_uuid,
        'workspace_uuid': WORKSPACE,
        'name': name,
        'description': f'{name}的说明',
        'adapter': 'bizsystem',
        'adapter_config': {},
        'enable': True,
    }


@pytest.fixture
async def ap(tmp_path):
    """Core's persistence on SQLite, enforcing foreign keys as Core does, with two employees."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "workbench.db"}')
    sa.event.listen(engine.sync_engine, 'connect', _enable_foreign_keys)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            sa.insert(Workspace).values(
                uuid=WORKSPACE, instance_uuid='instance', name='Workspace', slug='workspace', source='cloud_projection'
            )
        )
        await conn.execute(sa.insert(Bot), [bot_row(BOT, '演示助手'), bot_row(OTHER_BOT, '演示质检助手')])
        await conn.execute(
            sa.insert(BizSystemEmployee),
            [
                {'workspace_uuid': WORKSPACE, 'user_id': who.user_id, 'user_name': who.user_name}
                for who in (EMPLOYEE, COLLEAGUE)
            ],
        )
    binding = SimpleNamespace(instance_uuid='instance', workspace_uuid=WORKSPACE, placement_generation=1)
    ap = SimpleNamespace(
        persistence_mgr=CorePersistence(engine),
        workbench_account_service=SimpleNamespace(may_use=AsyncMock(return_value=True)),
        workbench_schedule_service=SimpleNamespace(delete_for_task=AsyncMock()),
        workspace_service=SimpleNamespace(get_execution_binding=AsyncMock(return_value=binding)),
        logger=Mock(),
    )
    ap.artifact_service = ArtifactService(ap)
    content = ContentStore(ap)
    # The placement check needs Core's registry; the context the store gets is asserted instead.
    content._validate = AsyncMock()
    ap.storage_mgr = SimpleNamespace(content_store=content)
    yield ap
    await engine.dispose()


@pytest.fixture
def service(ap):
    service = WorkbenchTaskService(ap)
    service.runs = FakeRuns()
    return service


async def new_task(service, who=EMPLOYEE, bot=BOT) -> str:
    return (await service.create(who, {'bot_uuid': bot}))['uuid']


def start(service, task: str, run_id: str | None = None, who=EMPLOYEE) -> WorkbenchRun:
    """Put a run of the task in progress, as sending a message does."""
    run = WorkbenchRun(key=(who.workspace_uuid, who.user_id, task), run_id=run_id)
    service.runs.running[run.key] = run
    return run


async def add_run(
    ap,
    task: str,
    *,
    status: str,
    events: typing.Sequence[dict] = (),
    text: str | None = None,
    run_id: str | None = None,
    content_json: dict | None = None,
    who=EMPLOYEE,
    workspace: str = WORKSPACE,
    created_at: datetime.datetime | None = None,
) -> dict:
    """A run of the task as the orchestrator records it: the run, its events and the employee's message."""
    run_id = run_id or str(uuid.uuid4())
    event_id = f'wb:{task}:{uuid.uuid4()}'
    conversation = task_conversation(who.user_id, task)
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.insert(AgentRun).values(
                run_id=run_id,
                event_id=event_id,
                runner_id='runner-1',
                conversation_id=conversation,
                workspace_id=workspace,
                bot_id=BOT,
                status=status,
                **({'created_at': created_at} if created_at is not None else {}),
            )
        )
        for event in events:
            await conn.execute(
                sa.insert(AgentRunEvent).values(
                    run_id=run_id,
                    sequence=event['sequence'],
                    type=event['type'],
                    data_json=json.dumps(event['data']) if event.get('data') is not None else None,
                    usage_json=json.dumps(event['usage']) if event.get('usage') is not None else None,
                )
            )
        if text is not None:
            await conn.execute(
                sa.insert(Transcript).values(
                    transcript_id=str(uuid.uuid4()),
                    event_id=event_id,
                    conversation_id=conversation,
                    workspace_id=WORKSPACE,
                    role='user',
                    content=text,
                    content_json=json.dumps(content_json) if content_json is not None else None,
                    seq=0,
                )
            )
    return {'run_id': run_id, 'event_id': event_id}


async def rows(ap, model) -> list:
    async with ap.persistence_mgr.get_db_engine().connect() as conn:
        return (await conn.execute(sa.select(model))).all()


def denied(error: pytest.ExceptionInfo) -> tuple[int, str]:
    return error.value.status, error.value.code


# -- tasks --------------------------------------------------------------------------------------


async def test_an_employee_creates_renames_and_lists_their_own_tasks(service):
    first = await service.create(EMPLOYEE, {'bot_uuid': BOT})
    second = await new_task(service, bot=OTHER_BOT)
    await new_task(service, who=COLLEAGUE)

    assert set(first) == {'uuid', 'bot_uuid', 'title', 'created_at', 'updated_at'}
    assert (first['bot_uuid'], first['title']) == (BOT, '')
    assert first['created_at'] == first['updated_at']
    assert datetime.datetime.fromisoformat(first['created_at']).utcoffset() == datetime.timedelta(0)
    assert await service.get(EMPLOYEE, first['uuid']) == first

    renamed = await service.rename(EMPLOYEE, first['uuid'], {'title': '  演示周报  '})
    assert renamed == {**first, 'title': '演示周报'}
    assert (await service.get(EMPLOYEE, first['uuid']))['title'] == '演示周报'

    # The task most recently written in comes first.
    await service.send(EMPLOYEE, first['uuid'], {'text': 'hello'})
    listed = (await service.list_tasks(EMPLOYEE))['tasks']
    assert [task['uuid'] for task in listed] == [first['uuid'], second]
    assert listed[0]['updated_at'] > listed[0]['created_at']
    assert len((await service.list_tasks(COLLEAGUE))['tasks']) == 1


async def test_creating_a_task_needs_a_bot_the_employee_may_use(ap, service):
    for payload in (None, [], {}, {'bot_uuid': ''}, {'bot_uuid': 7}):
        with pytest.raises(WorkbenchError) as error:
            await service.create(EMPLOYEE, payload)
        assert denied(error) == (400, 'bad_request')

    ap.workbench_account_service.may_use.return_value = False
    with pytest.raises(WorkbenchError) as error:
        await service.create(EMPLOYEE, {'bot_uuid': OTHER_BOT})

    assert denied(error) == (403, 'not_assigned')
    ap.workbench_account_service.may_use.assert_awaited_with(EMPLOYEE, OTHER_BOT)
    assert await rows(ap, WorkbenchTask) == []


@pytest.mark.parametrize(
    'call',
    [
        lambda service, task: service.get(EMPLOYEE, task),
        lambda service, task: service.rename(EMPLOYEE, task, {'title': 'x'}),
        lambda service, task: service.delete(EMPLOYEE, task),
        lambda service, task: service.cancel(EMPLOYEE, task),
        lambda service, task: service.send(EMPLOYEE, task, {'text': 'hello'}),
        lambda service, task: service.history(EMPLOYEE, task, None, None),
        lambda service, task: service.stream(EMPLOYEE, task, None),
    ],
    ids=['get', 'rename', 'delete', 'cancel', 'send', 'history', 'stream'],
)
async def test_only_the_owner_finds_a_task(service, call):
    colleagues = await new_task(service, who=COLLEAGUE)

    for task in ('not-a-uuid', str(uuid.uuid4()), colleagues):
        with pytest.raises(WorkbenchError) as error:
            await call(service, task)
        assert denied(error) == (404, 'task_not_found')
    assert service.runs.sent == [] and service.runs.cancelled == []
    assert (await service.get(COLLEAGUE, colleagues))['title'] == ''


async def test_a_title_is_one_to_a_hundred_characters(service):
    task = await new_task(service)

    for payload in ({'title': ''}, {'title': '   '}, {'title': 'x' * 101}, {'title': 3}, None):
        with pytest.raises(WorkbenchError) as error:
            await service.rename(EMPLOYEE, task, payload)
        assert denied(error) == (400, 'bad_request')
    assert (await service.rename(EMPLOYEE, task, {'title': 'x' * 100}))['title'] == 'x' * 100


async def test_the_first_message_names_the_task_as_its_run_starts(service):
    task = await new_task(service)
    created = await service.get(EMPLOYEE, task)
    first = '  ' + '一二三四五六七八九十' * 4 + '  '

    await service.send(EMPLOYEE, task, {'text': first})
    named = await service.get(EMPLOYEE, task)
    await service.send(EMPLOYEE, task, {'text': '第二条消息'})

    assert service.runs.sent[0] == (EMPLOYEE.user_id, task, BOT, first.strip())
    assert named['title'] == first.strip()[:30]
    assert named['updated_at'] > created['updated_at']
    assert (await service.get(EMPLOYEE, task))['title'] == named['title']

    # A name the employee gave before the first message stays.
    renamed = await new_task(service)
    await service.rename(EMPLOYEE, renamed, {'title': '演示任务'})
    await service.send(EMPLOYEE, renamed, {'text': 'hello'})
    assert (await service.get(EMPLOYEE, renamed))['title'] == '演示任务'


async def test_a_task_deleted_before_its_run_starts_is_not_answered(service):
    task = await new_task(service)
    send = service.runs.send

    async def delete_then_send(employee, task_uuid, *args):
        await service.delete(EMPLOYEE, task_uuid)
        return await send(employee, task_uuid, *args)

    service.runs.send = delete_then_send
    with pytest.raises(WorkbenchError) as error:
        await service.send(EMPLOYEE, task, {'text': 'hello'})

    assert denied(error) == (404, 'task_not_found')
    assert (await service.list_tasks(EMPLOYEE))['tasks'] == []


async def test_a_message_needs_text_and_a_bot_still_assigned(ap, service):
    task = await new_task(service)

    for payload in (None, [], {}, {'text': '   '}, {'text': 5}, {'text': 'x' * 8001}):
        with pytest.raises(WorkbenchError) as error:
            await service.send(EMPLOYEE, task, payload)
        assert denied(error) == (400, 'bad_request')

    ap.workbench_account_service.may_use.return_value = False
    with pytest.raises(WorkbenchError) as error:
        await service.send(EMPLOYEE, task, {'text': 'hello'})

    assert denied(error) == (403, 'not_assigned')
    ap.workbench_account_service.may_use.assert_awaited_with(EMPLOYEE, BOT)
    assert service.runs.sent == []
    assert (await service.get(EMPLOYEE, task))['title'] == ''


async def test_deleting_a_task_stops_its_run_and_keeps_its_record(ap, service):
    task = await new_task(service)
    kept = await new_task(service)
    await add_run(ap, task, status='completed', text='hello')

    assert await service.cancel(EMPLOYEE, task) == {'cancelled': True}
    assert await service.delete(EMPLOYEE, task) == {'deleted': True}

    assert service.runs.cancelled == [(WORKSPACE, EMPLOYEE.user_id, task)] * 2
    ap.workbench_schedule_service.delete_for_task.assert_awaited_once_with(EMPLOYEE, task)
    with pytest.raises(WorkbenchError):
        await service.get(EMPLOYEE, task)
    assert [item['uuid'] for item in (await service.list_tasks(EMPLOYEE))['tasks']] == [kept]
    # The admin still sees the conversation.
    assert len(await rows(ap, AgentRun)) == 1 and len(await rows(ap, Transcript)) == 1


async def test_deleting_the_bot_deletes_its_tasks(ap, service):
    await new_task(service)
    kept = await new_task(service, bot=OTHER_BOT)

    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(sa.delete(Bot).where(Bot.uuid == BOT))

    assert [item['uuid'] for item in (await service.list_tasks(EMPLOYEE))['tasks']] == [kept]


# -- files --------------------------------------------------------------------------------------


async def held_file(ap, task: str, name: str, mime_type: str, body: bytes, minute: int) -> str:
    """A run output the task holds, as the run channel pins it when a tool exports it."""
    artifact_id = 'art_' + uuid.uuid4().hex
    ref = 'ct1_' + hashlib.sha256(artifact_id.encode()).hexdigest()
    digest = hashlib.sha256(body).hexdigest()
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.insert(ContentObject).values(
                ref=ref,
                workspace_uuid=WORKSPACE,
                owner_type='run_output',
                owner='run-1',
                key=name,
                digest=digest,
                size=len(body),
                backend='database',
                value=body,
            )
        )
        await conn.execute(
            sa.insert(Artifact).values(
                id=artifact_id,
                workspace_uuid=WORKSPACE,
                owner_type='run_output',
                owner_id='run-1',
                name=name,
                mime_type=mime_type,
                size=len(body),
                digest=digest,
                content_ref=ref,
                created_at=datetime.datetime(2026, 12, 6, 9, minute),
            )
        )
        await conn.execute(
            sa.insert(ArtifactReference).values(
                workspace_uuid=WORKSPACE, artifact_id=artifact_id, holder_type='workbench_task', holder_id=task
            )
        )
    return artifact_id


async def test_a_task_lists_the_files_it_holds_newest_first(ap, service):
    task = await new_task(service)
    other = await new_task(service)
    csv = await held_file(ap, task, 'demo-inspection.csv', 'text/csv', b'DEMO-1,ok\n', 1)
    html = await held_file(ap, task, 'demo-report.html', 'text/html', b'<p>DEMO</p>', 2)
    await held_file(ap, other, 'demo-other.csv', 'text/csv', b'DEMO-2\n', 3)

    listed = (await service.list_artifacts(EMPLOYEE, task))['artifacts']

    assert [item['artifact_id'] for item in listed] == [html, csv]
    assert listed[1] == {
        'artifact_id': csv,
        'name': 'demo-inspection.csv',
        'mime_type': 'text/csv',
        'size': 10,
        'run_id': 'run-1',
        'created_at': '2026-12-06T09:01:00+00:00',
    }
    assert [item['name'] for item in (await service.list_artifacts(EMPLOYEE, other))['artifacts']] == ['demo-other.csv']
    with pytest.raises(WorkbenchError) as error:
        await service.list_artifacts(COLLEAGUE, task)
    assert denied(error) == (404, 'task_not_found')


async def test_a_file_is_read_only_through_the_task_that_holds_it(ap, service):
    task = await new_task(service)
    other = await new_task(service)
    held = await held_file(ap, task, 'demo-inspection.csv', 'text/csv', b'DEMO-1,ok\n', 1)

    read = await service.artifact_content(EMPLOYEE, task, held)

    assert read['content'] == b'DEMO-1,ok\n' and read['metadata']['name'] == 'demo-inspection.csv'
    # The Workspace's own trusted context, not one the employee supplies.
    context = ap.storage_mgr.content_store._validate.await_args.args[0]
    assert (context.workspace_uuid, context.placement_generation, context.trigger_principal.principal_type) == (
        WORKSPACE,
        1,
        PrincipalType.SYSTEM,
    )
    for who, task_uuid, artifact_id, code in [
        (COLLEAGUE, task, held, 'task_not_found'),
        (EMPLOYEE, other, held, 'artifact_not_found'),
        (EMPLOYEE, task, 'art_' + 'f' * 32, 'artifact_not_found'),
        (EMPLOYEE, task, 'demo-inspection.csv', 'artifact_not_found'),
    ]:
        with pytest.raises(WorkbenchError) as error:
            await service.artifact_content(who, task_uuid, artifact_id)
        assert denied(error) == (404, code)
    # A read leaves no lease behind.
    assert [row.holder_type for row in await rows(ap, ArtifactReference)] == ['workbench_task']


async def test_deleting_a_task_lets_go_of_its_files(ap, service):
    task = await new_task(service)
    kept = await new_task(service)
    gone = await held_file(ap, task, 'demo-inspection.csv', 'text/csv', b'DEMO-1,ok\n', 1)
    still = await held_file(ap, kept, 'demo-other.csv', 'text/csv', b'DEMO-2\n', 2)

    await service.delete(EMPLOYEE, task)

    assert [(row.artifact_id, row.holder_id) for row in await rows(ap, ArtifactReference)] == [(still, kept)]
    # Collection removes the released file next; the other task's file stays.
    expiry = {row.id: row.expires_at for row in await rows(ap, Artifact)}
    assert expiry[gone] is not None and expiry[still] is None
    assert (await service.artifact_content(EMPLOYEE, kept, still))['content'] == b'DEMO-2\n'


async def test_an_admin_reads_an_employees_task_files_as_the_employee_does(ap, service):
    ap.workbench_account_service.require_local = Mock()
    task = await new_task(service)
    held = await held_file(ap, task, 'demo-inspection.csv', 'text/csv', b'DEMO-1,ok\n', 1)

    listed = await service.employee_artifacts(WORKSPACE, EMPLOYEE.user_id, task)
    read = await service.employee_artifact_content(WORKSPACE, EMPLOYEE.user_id, task, held)

    assert listed == await service.list_artifacts(EMPLOYEE, task)
    assert read['content'] == b'DEMO-1,ok\n' and read['metadata']['name'] == 'demo-inspection.csv'
    for user_id, workspace, code in [
        (COLLEAGUE.user_id, WORKSPACE, 'task_not_found'),
        ('demo-missing', WORKSPACE, 'employee_not_found'),
        (EMPLOYEE.user_id, str(uuid.uuid4()), 'employee_not_found'),
    ]:
        for call in (
            service.employee_artifacts(workspace, user_id, task),
            service.employee_artifact_content(workspace, user_id, task, held),
        ):
            with pytest.raises(WorkbenchError) as error:
                await call
            assert denied(error) == (404, code)


def test_the_admin_file_operations_need_member_invite_and_stay_off_plugins_and_assistants():
    catalog = {operation.operation_id: operation for operation in operations()}

    for operation_id in ('workbench.employee_tasks.artifacts', 'workbench.employee_tasks.artifact_content'):
        assert catalog[operation_id].permission == Permission.MEMBER_INVITE
        assert not catalog[operation_id].side_effect
        assert get_operation_doc(operation_id).exposure == 'none'


# -- task status --------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ('recorded_status', 'in_progress', 'status'),
    [
        (None, False, None),
        (None, True, 'running'),
        ('running', True, 'running'),
        ('completed', False, 'completed'),
        ('failed', False, 'failed'),
        ('cancelled', False, 'cancelled'),
        ('timeout', False, 'failed'),
        # Left unfinished by a restart: no run is in progress any more.
        ('created', False, 'failed'),
        ('queued', False, 'failed'),
        ('claimed', False, 'failed'),
        ('running', False, 'failed'),
    ],
)
async def test_a_task_lists_the_status_of_its_latest_run(ap, service, recorded_status, in_progress, status):
    task = await new_task(service)
    if recorded_status is not None:
        older = 'cancelled' if recorded_status == 'completed' else 'completed'
        await add_run(ap, task, status=older, created_at=datetime.datetime(2026, 1, 1, 8))
        await add_run(ap, task, status=recorded_status, created_at=datetime.datetime(2026, 1, 2, 8))
    if in_progress:
        start(service, task)

    (listed,) = (await service.list_tasks(EMPLOYEE))['tasks']

    assert listed['status'] == status
    if recorded_status is None:
        assert listed['last_run_at'] is None
    else:
        assert listed['last_run_at'] == '2026-01-02T08:00:00+00:00'


async def test_a_task_status_counts_only_runs_of_the_employees_workspace(ap, service):
    task = await new_task(service)
    await add_run(ap, task, status='completed', created_at=datetime.datetime(2026, 1, 1, 8))
    # agent_run has no row-level security: only the query's Workspace condition keeps this run out.
    await add_run(ap, task, status='cancelled', workspace=str(uuid.uuid4()))

    (listed,) = (await service.list_tasks(EMPLOYEE))['tasks']

    assert (listed['status'], listed['last_run_at']) == ('completed', '2026-01-01T08:00:00+00:00')


async def add_tasks(ap, count: int) -> None:
    """Tasks of the employee, each with one completed run, written at once."""
    tasks = [str(uuid.uuid4()) for _ in range(count)]
    now = datetime.datetime(2026, 1, 1)
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.insert(WorkbenchTask),
            [
                {
                    'uuid': task,
                    'workspace_uuid': WORKSPACE,
                    'user_id': EMPLOYEE.user_id,
                    'bot_uuid': BOT,
                    'title': '',
                    'created_at': now,
                    'updated_at': now,
                }
                for task in tasks
            ],
        )
        await conn.execute(
            sa.insert(AgentRun),
            [
                {
                    'run_id': str(uuid.uuid4()),
                    'runner_id': 'runner-1',
                    'conversation_id': task_conversation(EMPLOYEE.user_id, task),
                    'workspace_id': WORKSPACE,
                    'bot_id': BOT,
                    'status': 'completed',
                }
                for task in tasks
            ],
        )


async def test_listing_takes_as_many_queries_for_the_most_tasks_as_for_two(ap, service):
    engine = ap.persistence_mgr.get_db_engine().sync_engine
    statements: list[str] = []

    def record(conn, cursor, statement, parameters, context, executemany):
        statements.append(statement)

    await add_tasks(ap, 2)
    sa.event.listen(engine, 'before_cursor_execute', record)
    try:
        two = (await service.list_tasks(EMPLOYEE))['tasks']
        for_two = len(statements)
        await add_tasks(ap, MAX_TASKS - 2)
        statements.clear()
        most = (await service.list_tasks(EMPLOYEE))['tasks']
        for_most = len(statements)
    finally:
        sa.event.remove(engine, 'before_cursor_execute', record)

    assert (len(two), len(most)) == (2, MAX_TASKS)
    assert {task['status'] for task in most} == {'completed'}
    assert for_two == for_most


# -- attaching to a run -------------------------------------------------------------------------


async def test_a_task_with_no_run_in_progress_streams_one_idle_frame(ap, service):
    task = await new_task(service)
    await add_run(ap, task, status='completed', events=answer('好的'))

    stream = await service.stream(EMPLOYEE, task, None)

    assert [await stream.next()] == recorded('idle_stream') == [IDLE_FRAME]


@pytest.mark.parametrize(('after', 'replayed'), [(None, [1, 3]), ('1', [3]), ('3', [])])
async def test_a_stream_replays_the_run_then_follows_it_without_repeats(ap, service, after, replayed):
    task = await new_task(service)
    # Recorded before the stream reads the ledger. run.started is not shown, and the first delta
    # is set again by the second, so the replay leaves both out.
    recorded_events = [
        {'type': 'run.started', 'run_id': 'run-1', 'sequence': 0, 'data': {}},
        {'type': 'tool.call.started', 'run_id': 'run-1', 'sequence': 1, 'data': {'tool_call_id': 't1'}},
        delta(2, '好', 1),
        delta(3, '好的', 2),
    ]
    await add_run(ap, task, status='running', run_id='run-1', events=recorded_events)
    run = start(service, task, run_id='run-1')

    stream = await service.stream(EMPLOYEE, task, after)
    # The last recorded event reaches the subscribers only after the read, then the run goes on.
    for event in (delta(3, '好的', 2), completed_message(4, '好的')):
        run.publish(visible_frame(event))
    run.publish({'kind': 'completed', 'data': {'run_id': 'run-1'}})
    frames = []
    while not frames or frames[-1]['kind'] != 'completed':
        frames.append(await asyncio.wait_for(stream.next(), timeout=5))
    stream.close()

    assert [frame['data']['sequence'] for frame in frames[: len(replayed)]] == replayed
    assert [frame['data']['sequence'] for frame in frames[len(replayed) : -1]] == [4]
    assert frames[-1] == {'kind': 'completed', 'data': {'run_id': 'run-1'}}
    assert run.subscribers == []


async def test_a_stream_of_a_run_not_yet_recorded_reads_only_live_frames(ap, service):
    task = await new_task(service)
    run = start(service, task)

    stream = await service.stream(EMPLOYEE, task, None)
    run.publish(visible_frame(delta(1, '好', 1)))

    assert await asyncio.wait_for(stream.next(), timeout=5) == visible_frame(delta(1, '好', 1))


async def test_a_sequence_from_an_earlier_run_does_not_cut_the_next_run(ap, service):
    task = await new_task(service)
    recorded_events = [
        {'type': 'tool.call.started', 'run_id': 'run-1', 'sequence': 1, 'data': {'tool_call_id': 't1'}},
        delta(2, '好', 1),
    ]
    await add_run(ap, task, status='running', run_id='run-1', events=recorded_events)
    start(service, task, run_id='run-1')

    # The client last saw sequence 5 of a run that ended while it was away: it is told the run
    # it follows is over, and reads the history for the newer turn.
    earlier = await service.stream(EMPLOYEE, task, '5', 'run-0')
    same = await service.stream(EMPLOYEE, task, '1', 'run-1')

    assert [await earlier.next()] == [IDLE_FRAME]
    assert (await asyncio.wait_for(same.next(), timeout=5))['data']['sequence'] == 2
    same.close()


async def test_a_run_with_no_id_yet_is_told_apart_by_its_first_frame(service):
    task = await new_task(service)
    # A run has started but produced no event yet, so it has no run id.
    run = start(service, task)
    # One client followed a run that ended while it was away; the other saw this run's first
    # event in the history before the run took its id from it.
    other = await service.stream(EMPLOYEE, task, '3', 'run-0')
    same = await service.stream(EMPLOYEE, task, '1', 'run-1')
    waiting = asyncio.ensure_future(other.next())
    await asyncio.sleep(0.01)
    assert not waiting.done()

    run.run_id = 'run-1'
    for event in (delta(1, '好', 1), delta(2, '好的', 2)):
        run.publish(visible_frame(event))

    # The first reads the history again, which has this run's turn by now; the second goes on.
    assert await asyncio.wait_for(waiting, timeout=5) == IDLE_FRAME
    assert (await asyncio.wait_for(same.next(), timeout=5))['data']['sequence'] == 2
    other.close()
    same.close()
    assert run.subscribers == []


async def test_a_run_that_ends_with_no_id_is_not_the_one_the_client_follows(service):
    task = await new_task(service)
    run = start(service, task)

    stream = await service.stream(EMPLOYEE, task, '3', 'run-0')
    run.publish(dict(CANCELLED_FRAME))

    assert await asyncio.wait_for(stream.next(), timeout=5) == IDLE_FRAME


async def test_a_stream_resumes_after_an_integer_sequence(service):
    task = await new_task(service)

    with pytest.raises(WorkbenchError) as error:
        await service.stream(EMPLOYEE, task, 'x')

    assert denied(error) == (400, 'bad_request')


# -- history ------------------------------------------------------------------------------------


def delta(sequence: int, text: str, msg_sequence: int = 0, **message) -> dict:
    chunk = {'role': 'assistant', 'content': text, 'msg_sequence': msg_sequence, **message}
    return {'type': 'message.delta', 'run_id': 'run-1', 'sequence': sequence, 'data': {'chunk': chunk}}


def completed_message(sequence: int, text: str) -> dict:
    message = {'role': 'assistant', 'content': text}
    return {'type': 'message.completed', 'run_id': 'run-1', 'sequence': sequence, 'data': {'message': message}}


def run_completed(sequence: int) -> dict:
    return {'type': 'run.completed', 'run_id': 'run-1', 'sequence': sequence, 'data': {}, 'usage': {'total_tokens': 3}}


def answer(text: str) -> list[dict]:
    return [delta(1, text[:1], 1), delta(2, text, 2), completed_message(3, text), run_completed(4)]


async def test_history_pages_turns_from_the_newest_page_back(ap, service):
    task = await new_task(service)
    other = await new_task(service)
    runs = [
        await add_run(ap, task, status='completed', events=answer(f'回答{index}'), text=f'问题{index}')
        for index in range(3)
    ]
    await add_run(ap, other, status='completed', events=answer('别的任务'), text='别的任务')
    await add_run(ap, task, status='completed', events=answer('别人的'), text='别人的', who=COLLEAGUE)

    page = await service.history(EMPLOYEE, task, None, '2')
    older = await service.history(EMPLOYEE, task, page['next_before'], '2')

    assert [turn['event_id'] for turn in page['turns']] == [runs[1]['event_id'], runs[2]['event_id']]
    assert [turn['text'] for turn in page['turns']] == ['问题1', '问题2']
    assert isinstance(page['next_before'], str)
    assert [turn['text'] for turn in older['turns']] == ['问题0'] and older['next_before'] is None
    turn = older['turns'][0]
    assert set(turn) == {'event_id', 'text', 'attachments', 'created_at', 'frames', 'feedback'}
    assert datetime.datetime.fromisoformat(turn['created_at']).utcoffset() == datetime.timedelta(0)
    assert merged(turn['frames']) == [{'kind': 'message', 'text': '回答0', 'reasoning': ''}]
    assert turn['frames'][-1] == {'kind': 'completed', 'data': {'run_id': runs[0]['run_id']}}
    assert (await service.history(EMPLOYEE, task, None, None))['next_before'] is None


async def test_history_shows_the_whole_message_and_runs_without_one(ap, service):
    task = await new_task(service)
    whole = '这是一条完整的消息'
    await add_run(
        ap, task, status='completed', text=whole[:4], content_json={'content': [{'type': 'text', 'text': whole}]}
    )
    await add_run(ap, task, status='running', run_id='run-1')
    start(service, task, run_id='run-1')

    first, running = (await service.history(EMPLOYEE, task, None, None))['turns']

    assert first['text'] == whole
    assert running['text'] == '' and running['frames'] == []


async def test_history_ends_a_run_a_restart_cut_off_as_failed(ap, service):
    task = await new_task(service)
    started = {'type': 'tool.call.started', 'run_id': 'run-1', 'sequence': 1, 'data': {'tool_call_id': 't1'}}
    await add_run(ap, task, status='running', run_id='run-1', events=[started])
    # The run in progress now is a later one; run-1 was left unfinished by a restart.
    await add_run(ap, task, status='running', run_id='run-2')
    start(service, task, run_id='run-2')

    cut_off, running = (await service.history(EMPLOYEE, task, None, None))['turns']

    assert cut_off['frames'][-1]['kind'] == 'error' and cut_off['frames'][-1]['code'] == 'runner_error'
    assert running['frames'] == []
    service.runs.running.clear()
    (alone, _) = (await service.history(EMPLOYEE, task, None, None))['turns']
    assert (await service.list_tasks(EMPLOYEE))['tasks'][0]['status'] == 'failed'
    assert alone['frames'][-1]['code'] == 'runner_error'


@pytest.mark.parametrize(('before', 'limit'), [(None, '0'), (None, '51'), (None, 'x'), ('x', None), (None, '1.5')])
async def test_history_pages_are_one_to_fifty_turns(service, before, limit):
    task = await new_task(service)

    with pytest.raises(WorkbenchError) as error:
        await service.history(EMPLOYEE, task, before, limit)

    assert denied(error) == (400, 'bad_request')


def recorded(name: str) -> list[dict]:
    lines = (RECORDED / f'{name}.ndjson').read_text(encoding='utf-8').splitlines()
    return [json.loads(line) for line in lines]


@pytest.mark.parametrize(
    ('name', 'status'), [('agent_run', 'completed'), ('cancelled_run', 'cancelled'), ('failed_run', 'failed')]
)
async def test_history_merges_to_what_the_live_stream_showed(ap, service, name, status):
    *live, terminal = recorded(name)
    events = [frame['data'] for frame in live]
    task = await new_task(service)
    await add_run(ap, task, status=status, events=events, run_id=events[0]['run_id'], text='演示问题')

    (turn,) = (await service.history(EMPLOYEE, task, None, None))['turns']
    frames = turn['frames']

    assert frames[-1] == terminal
    assert merged(frames) == merged(live)
    # History leaves out only deltas a later delta replaces; every other frame is the live one.
    assert all(frame in live for frame in frames[:-1])
    dropped = [frame['data'] for frame in live if frame not in frames]
    assert all(event['type'] == 'message.delta' for event in dropped)
    if name == 'agent_run':
        assert [event['sequence'] for event in dropped] == [5, 6]


def live_frames(events: list[dict]) -> list[dict]:
    return [frame for frame in map(visible_frame, events) if frame is not None]


@pytest.mark.parametrize(
    'events',
    [
        # Raw deltas append to each other: none can go.
        [delta(1, '你'), delta(2, '好'), completed_message(3, '你好'), run_completed(4)],
        # Reasoning a later delta only keeps: the delta carrying it stays.
        [
            delta(1, '答', 1, provider_specific_fields={'reasoning_content': '先想一想'}),
            delta(2, '答案', 2),
            run_completed(3),
        ],
        [delta(1, '答', 1, reasoning_content='先想一想'), delta(2, '答案', 2), run_completed(3)],
        # Thinking inside the text is part of the text that the next delta replaces.
        [delta(1, '<think>想', 1), delta(2, '<think>想好了</think>答案', 2), run_completed(3)],
        # A snapshot after a tool call repeats the earlier answer, which the merge hides.
        [
            delta(1, '先查', 1),
            delta(2, '先查一下', 2),
            {'type': 'tool.call.started', 'sequence': 3, 'data': {'tool_call_id': 't1', 'tool_name': 'lookup'}},
            {'type': 'tool.call.completed', 'sequence': 4, 'data': {'tool_call_id': 't1', 'result': {'ok': True}}},
            delta(5, '先查一下结果', 3),
            delta(6, '先查一下结果是三', 4),
            run_completed(7),
        ],
        # Whole-text deltas, and a raw delta after them that appends again.
        [delta(1, 'a', 0, all_content='a'), delta(2, 'ab', 0, all_content='ab'), delta(3, 'c'), run_completed(4)],
        [{'type': 'run.started', 'sequence': 0}, delta(1, '好', 1), delta(2, '好的', 2), run_completed(3)],
    ],
    ids=['raw', 'reasoning-field', 'reasoning-message', 'think-tag', 'after-tool', 'all-content', 'unseen-events'],
)
def test_history_frames_merge_as_the_live_frames(events):
    live = live_frames(events)
    frames = history_frames({'run_id': 'run-1', 'status': 'completed'}, events)

    assert merged(frames) == merged(live)
    assert all(frame in live for frame in frames[:-1])


def test_history_keeps_deltas_that_build_on_each_other():
    raw = [delta(1, '你'), delta(2, '好'), run_completed(3)]
    reasoning = [delta(1, '答', 1, reasoning_content='想'), delta(2, '答案', 2), run_completed(3)]

    assert history_frames({'run_id': 'run-1', 'status': 'running'}, raw) == live_frames(raw)
    assert history_frames({'run_id': 'run-1', 'status': 'running'}, reasoning) == live_frames(reasoning)


@pytest.mark.parametrize(
    ('status', 'events', 'terminal'),
    [
        ('completed', [], {'kind': 'completed', 'data': {'run_id': 'run-1'}}),
        ('cancelled', [], CANCELLED_FRAME),
        ('timeout', [], {'kind': 'error', 'code': 'runner_error', 'msg': 'Agent runner execution failed.'}),
        (
            'failed',
            [
                {'type': 'run.failed', 'sequence': 1, 'data': {'code': 'runner.first', 'error': 'x'}},
                {'type': 'run.failed', 'sequence': 2, 'data': {'code': 'runner.timeout', 'error': 'x'}},
            ],
            {'kind': 'error', 'code': 'runner.timeout', 'msg': 'Agent runner execution failed.'},
        ),
        (
            'failed',
            [{'type': 'run.failed', 'sequence': 1, 'data': {}}],
            {'kind': 'error', 'code': 'runner_error', 'msg': 'Agent runner execution failed.'},
        ),
        # A run still going has no end yet.
        ('running', [delta(1, '好')], None),
        ('queued', [], None),
    ],
)
def test_each_run_state_ends_with_its_frame(status, events, terminal):
    frames = history_frames({'run_id': 'run-1', 'status': status}, events)

    if terminal is None:
        assert all(frame['kind'] == 'result' for frame in frames)
    else:
        assert frames[-1] == terminal


def test_a_failed_run_shows_its_code_without_its_text():
    leak = 'request to https://runner.example.com/v1 failed'
    events = [
        {'type': 'run.failed', 'sequence': 1, 'data': {'error': leak, 'code': 'runner.llm_error', 'retryable': True}}
    ]

    frames = history_frames({'run_id': 'run-1', 'status': 'failed', 'status_reason': leak}, events)

    assert frames[0]['data']['data'] == {'code': 'runner.llm_error', 'retryable': True}
    assert leak not in json.dumps(frames)


# -- routes -------------------------------------------------------------------------------------


@pytest.fixture
async def client(ap, service):
    app = quart.Quart(__name__)
    account = SimpleNamespace(uuid='account-1', user='demo@employee.invalid')
    ap.user_service = SimpleNamespace(get_authenticated_account=AsyncMock(return_value=account))
    ap.workbench_account_service.current_employee = AsyncMock(return_value=EMPLOYEE)
    ap.workbench_task_service = service
    router = WorkbenchRouterGroup(ap, app)
    await router.initialize()
    return app.test_client()


HEADERS = {'Authorization': 'Bearer demo-token'}


async def test_routes_serve_the_signed_in_employee(ap, client):
    created = await client.post('/api/v1/workbench/tasks', headers=HEADERS, json={'bot_uuid': BOT})
    task = (await created.get_json())['data']
    listed = await client.get('/api/v1/workbench/tasks', headers=HEADERS)
    renamed = await client.patch(f'/api/v1/workbench/tasks/{task["uuid"]}', headers=HEADERS, json={'title': '演示任务'})
    sent = await client.post(f'/api/v1/workbench/tasks/{task["uuid"]}/messages', headers=HEADERS, json={'text': 'hi'})
    body = await sent.get_data(as_text=True)
    streamed = await client.get(f'/api/v1/workbench/tasks/{task["uuid"]}/stream?after=3', headers=HEADERS)
    history = await client.get(f'/api/v1/workbench/tasks/{task["uuid"]}/history?limit=5', headers=HEADERS)
    cancelled = await client.post(f'/api/v1/workbench/tasks/{task["uuid"]}/cancel', headers=HEADERS)
    deleted = await client.delete(f'/api/v1/workbench/tasks/{task["uuid"]}', headers=HEADERS)
    missing = await client.get(f'/api/v1/workbench/tasks/{task["uuid"]}', headers=HEADERS)

    assert created.status_code == 200 and task['bot_uuid'] == BOT
    assert [item['uuid'] for item in (await listed.get_json())['data']['tasks']] == [task['uuid']]
    assert (await renamed.get_json())['data']['title'] == '演示任务'
    assert sent.status_code == 200 and sent.content_type.startswith('application/x-ndjson')
    assert [json.loads(line) for line in body.splitlines() if line] == [
        {'kind': 'completed', 'data': {'run_id': 'run-1'}}
    ]
    assert streamed.status_code == 200 and streamed.content_type.startswith('application/x-ndjson')
    assert (await streamed.get_data(as_text=True)).splitlines() == [json.dumps(IDLE_FRAME)]
    assert (await history.get_json())['data'] == {'turns': [], 'next_before': None}
    assert (await cancelled.get_json())['data'] == {'cancelled': True}
    assert (await deleted.get_json())['data'] == {'deleted': True}
    assert missing.status_code == 404 and (await missing.get_json())['code'] == 'task_not_found'
    ap.workbench_account_service.current_employee.assert_awaited_with(
        ap.user_service.get_authenticated_account.return_value
    )


async def test_a_file_downloads_unless_it_is_safe_to_show(ap, service, client):
    task = await new_task(service)
    csv = await held_file(ap, task, 'demo-检验.csv', 'text/csv', b'DEMO-1,ok\n', 1)
    html = await held_file(ap, task, 'demo-report.html', 'text/html', b'<script>DEMO</script>', 2)
    files = f'/api/v1/workbench/tasks/{task}/artifacts'

    listed = await client.get(files, headers=HEADERS)
    shown = await client.get(f'{files}/{csv}/content?inline=1', headers=HEADERS)
    downloaded = await client.get(f'{files}/{csv}/content', headers=HEADERS)
    page = await client.get(f'{files}/{html}/content?inline=1', headers=HEADERS)
    missing = await client.get(f'{files}/art_{"f" * 32}/content', headers=HEADERS)

    assert [item['artifact_id'] for item in (await listed.get_json())['data']['artifacts']] == [html, csv]
    assert await shown.get_data() == b'DEMO-1,ok\n' and shown.headers['Content-Type'] == 'text/csv'
    assert shown.headers['Content-Disposition'] == "inline; filename*=UTF-8''demo-%E6%A3%80%E9%AA%8C.csv"
    assert downloaded.headers['Content-Disposition'].startswith('attachment;')
    # HTML never runs on the workbench's origin; the page previews it in a sandboxed frame.
    assert page.headers['Content-Disposition'] == "attachment; filename*=UTF-8''demo-report.html"
    for response in (shown, downloaded, page):
        assert response.headers['X-Content-Type-Options'] == 'nosniff'
        assert response.headers['Cache-Control'] == 'private, no-store'
    assert missing.status_code == 404 and (await missing.get_json())['code'] == 'artifact_not_found'


async def wait_for_subscriber(run: WorkbenchRun) -> None:
    async def subscribed():
        while not run.subscribers:
            await asyncio.sleep(0)

    await asyncio.wait_for(subscribed(), timeout=5)


async def test_leaving_a_stream_leaves_its_run_going(service, client):
    task = await new_task(service)
    run = start(service, task)
    run.task = asyncio.create_task(asyncio.Event().wait())

    async with client.request(f'/api/v1/workbench/tasks/{task}/stream', headers=HEADERS) as connection:
        await connection.send_complete()
        await wait_for_subscriber(run)
        run.publish(visible_frame(delta(1, '好', 1)))
        line = await asyncio.wait_for(connection.receive(), timeout=5)
        await connection.disconnect()

    assert json.loads(line) == visible_frame(delta(1, '好', 1))
    assert run.subscribers == [] and not run.task.done()
    run.task.cancel()


async def test_a_quiet_stream_keeps_alive_until_its_run_ends(service, client, monkeypatch):
    monkeypatch.setattr(workbench_routes, 'KEEPALIVE_SECONDS', 0.01)
    task = await new_task(service)
    run = start(service, task)

    async def finish():
        await wait_for_subscriber(run)
        await asyncio.sleep(0.1)
        run.publish(dict(CANCELLED_FRAME))

    finishing = asyncio.create_task(finish())
    response = await client.get(f'/api/v1/workbench/tasks/{task}/stream', headers=HEADERS)
    body = await response.get_data(as_text=True)
    await finishing

    assert body.startswith('\n') and [json.loads(line) for line in body.splitlines() if line] == [CANCELLED_FRAME]
    assert run.subscribers == []


async def test_routes_refuse_who_is_not_a_signed_in_employee(ap, client):
    anonymous = await client.get('/api/v1/workbench/tasks')
    ap.workbench_account_service.current_employee.side_effect = WorkbenchError(
        403, 'not_employee', 'this account is not an employee'
    )
    outsider = await client.get('/api/v1/workbench/tasks', headers=HEADERS)

    assert anonymous.status_code == 401
    assert outsider.status_code == 403 and (await outsider.get_json())['code'] == 'not_employee'


# -- the admin's list of runs (dev-docs/digital-employee/workbench-phase9.md) --------------------

# An employee ID with underscores: the list cuts it out of the conversation id by length.
UNDERSCORED = SimpleNamespace(workspace_uuid=WORKSPACE, user_id='demo_0003_x', user_name='演示员工丙')


@pytest.fixture
async def activity(ap, service):
    """The usage service beside the task service, and a third employee in a department."""
    ap.workbench_account_service.require_local = Mock()
    ap.workbench_task_service = service
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        department = (
            await conn.execute(
                sa.insert(BizSystemDepartment)
                .values(workspace_uuid=WORKSPACE, name='演示部门')
                .returning(BizSystemDepartment.id)
            )
        ).scalar_one()
        await conn.execute(
            sa.insert(BizSystemEmployee).values(
                workspace_uuid=WORKSPACE,
                user_id=UNDERSCORED.user_id,
                user_name=UNDERSCORED.user_name,
                department_id=department,
            )
        )
    return SimpleNamespace(usage=WorkbenchUsageService(ap), department=department)


def ago(**delta) -> datetime.datetime:
    return datetime.datetime.now(datetime.UTC).replace(tzinfo=None) - datetime.timedelta(**delta)


async def listed(activity, **filters) -> list[str]:
    return [item['run_id'] for item in (await activity.usage.list_activity(WORKSPACE, **filters))['items']]


async def test_the_activity_lists_each_run_newest_first_with_who_sent_what(ap, service, activity):
    mine = await new_task(service)
    theirs = await new_task(service, who=UNDERSCORED)
    first = await add_run(ap, mine, status='completed', text='查一下库存', created_at=ago(hours=3))
    second = await add_run(ap, theirs, status='timeout', text='=SUM(A1)', who=UNDERSCORED, created_at=ago(hours=2))
    # Outside the window, and in another Workspace: neither is listed.
    await add_run(ap, mine, status='completed', created_at=ago(days=8))
    await add_run(ap, mine, status='completed', workspace=str(uuid.uuid4()), created_at=ago(hours=1))
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.insert(MonitoringFeedback).values(
                id=str(uuid.uuid4()),
                workspace_uuid=WORKSPACE,
                timestamp=ago(hours=1),
                feedback_id=f'wb_{first["run_id"]}',
                feedback_type=2,
            )
        )

    page = await activity.usage.list_activity(WORKSPACE)

    assert page['next_before'] is None
    assert [
        (item['run_id'], item['user_id'], item['user_name'], item['department'], item['status'], item['text'])
        for item in page['items']
    ] == [
        (second['run_id'], UNDERSCORED.user_id, '演示员工丙', '演示部门', 'failed', '=SUM(A1)'),
        (first['run_id'], EMPLOYEE.user_id, '演示员工甲', None, 'completed', '查一下库存'),
    ]
    newest, oldest = page['items']
    assert (newest['feedback'], oldest['feedback']) == (None, 'dislike')
    assert oldest['task'] == {'uuid': mine, 'title': ''}
    assert (oldest['bot_uuid'], oldest['bot_name']) == (BOT, '演示助手')


async def test_the_activity_filters_by_employee_department_bot_and_status(ap, service, activity):
    mine = await new_task(service)
    theirs = await new_task(service, who=UNDERSCORED)
    done = await add_run(ap, mine, status='completed', created_at=ago(hours=4))
    timed_out = await add_run(ap, mine, status='timeout', created_at=ago(hours=3))
    unfinished = await add_run(ap, theirs, status='running', who=UNDERSCORED, created_at=ago(hours=2))
    live = await add_run(ap, theirs, status='running', who=UNDERSCORED, created_at=ago(hours=1))
    start(service, theirs, run_id=live['run_id'], who=UNDERSCORED)

    assert await listed(activity, user_id=UNDERSCORED.user_id) == [live['run_id'], unfinished['run_id']]
    assert await listed(activity, department_id=activity.department) == [live['run_id'], unfinished['run_id']]
    assert await listed(activity, department_id=activity.department + 1) == []
    assert len(await listed(activity, bot_uuid=BOT)) == 4
    assert await listed(activity, bot_uuid=OTHER_BOT) == []
    assert await listed(activity, status='running') == [live['run_id']]
    # A run the ledger has not ended and this process is not running has failed, as in the task list.
    assert await listed(activity, status='failed') == [unfinished['run_id'], timed_out['run_id']]
    assert await listed(activity, status='completed') == [done['run_id']]


async def test_the_activity_keeps_the_runs_of_a_deleted_task_and_pages_by_before(ap, service, activity):
    task = await new_task(service)
    runs = [await add_run(ap, task, status='completed', created_at=ago(hours=5 - n)) for n in range(3)]
    assert await service.delete(EMPLOYEE, task) == {'deleted': True}

    first = await activity.usage.list_activity(WORKSPACE, limit=2)
    rest = await activity.usage.list_activity(WORKSPACE, limit=2, before=first['next_before'])

    assert [item['run_id'] for item in first['items'] + rest['items']] == [run['run_id'] for run in reversed(runs)]
    assert rest['next_before'] is None
    assert [item['task'] for item in first['items'] + rest['items']] == [None] * 3


@pytest.mark.parametrize('filters', [{'days': 3}, {'status': 'queued'}, {'limit': 0}, {'limit': 101}])
async def test_the_activity_refuses_a_window_status_or_page_size_out_of_range(activity, filters):
    with pytest.raises(WorkbenchError) as error:
        await activity.usage.list_activity(WORKSPACE, **filters)
    assert denied(error) == (400, 'bad_request')
