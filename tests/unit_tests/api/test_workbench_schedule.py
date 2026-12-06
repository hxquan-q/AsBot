"""Scheduled tasks of the employee workbench (dev-docs/digital-employee/workbench.md)."""

from __future__ import annotations

import asyncio
import datetime
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
import quart
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

import langbot.pkg.core.app  # noqa: F401 -- load Core first, as the app does, so the workbench modules import in order
from langbot.pkg.api.http.controller.groups.workbench_schedule import WorkbenchScheduleRouterGroup
from langbot.pkg.api.http.service import workbench_schedule
from langbot.pkg.api.http.service.schedule import ScheduleService
from langbot.pkg.api.http.service.workbench_run import WorkbenchError, WorkbenchStream
from langbot.pkg.api.http.service.workbench_schedule import (
    MAX_SCHEDULES,
    TIMEOUT_SECONDS,
    WorkbenchScheduledExecutor,
    WorkbenchScheduleService,
    from_cron,
    to_cron,
)
from langbot.pkg.api.http.service.workbench_task import WorkbenchTaskService
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import BizSystemEmployee
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.workbench import WorkbenchTask
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.mgr import PersistenceManager
from langbot.pkg.persistence.repositories.schedule import SchedulerRepository
from langbot.pkg.schedule.spi import ErrorBucket, ScheduledExecutionContext

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
BOT = str(uuid.uuid4())
EMPLOYEE = SimpleNamespace(workspace_uuid=WORKSPACE, user_id='demo-0001', user_name='演示员工甲')
COLLEAGUE = SimpleNamespace(workspace_uuid=WORKSPACE, user_id='demo-0002', user_name='演示员工乙')
TIMEZONE = 'Asia/Shanghai'
WEEKDAYS_0900 = {'frequency': 'weekdays', 'time': '09:00'}


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


class FakeRuns:
    """Stands in for the run channel: each send gets the frames a test queued for it."""

    def __init__(self):
        self.sent: list[tuple] = []
        self.cancelled: list[tuple] = []
        self.frames: list[dict] = [{'kind': 'completed', 'data': {'run_id': 'run-1'}}]
        self.refusal: WorkbenchError | None = None

    async def send(self, employee, task_uuid, bot_uuid, text, on_start):
        if self.refusal is not None:
            raise self.refusal
        self.sent.append((employee.user_id, task_uuid, bot_uuid, text))
        await on_start()
        frames: asyncio.Queue = asyncio.Queue()
        for frame in self.frames:
            frames.put_nowait(frame)
        return WorkbenchStream(None, frames)

    def cancel(self, workspace_uuid, user_id, task_uuid):
        self.cancelled.append((workspace_uuid, user_id, task_uuid))
        return True

    def current(self, workspace_uuid, user_id, task_uuid):
        return None


@pytest.fixture
async def ap(tmp_path, monkeypatch):
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "schedule.db"}')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            sa.insert(Workspace).values(
                uuid=WORKSPACE, instance_uuid='instance', name='Workspace', slug='workspace', source='cloud_projection'
            )
        )
        await conn.execute(
            sa.insert(Bot).values(
                uuid=BOT,
                workspace_uuid=WORKSPACE,
                name='演示数字员工',
                description='',
                adapter='bizsystem',
                adapter_config={},
                enable=True,
            )
        )
        await conn.execute(
            sa.insert(BizSystemEmployee),
            [
                {
                    'workspace_uuid': WORKSPACE,
                    'user_id': who.user_id,
                    'user_name': who.user_name,
                    'account_uuid': f'account-{who.user_id}',
                }
                for who in (EMPLOYEE, COLLEAGUE)
            ],
        )
    monkeypatch.setattr(workbench_schedule, 'get_workspace_timezone', AsyncMock(return_value=TIMEZONE))
    persistence = CorePersistence(engine)
    ap = SimpleNamespace(
        persistence_mgr=persistence,
        instance_config=SimpleNamespace(data={}),
        deployment=SimpleNamespace(mode='local'),
        workbench_account_service=SimpleNamespace(may_use=AsyncMock(return_value=True)),
        logger=Mock(),
    )
    ap.schedule_service = ScheduleService(ap, repository=SchedulerRepository(persistence))
    ap.workbench_task_service = WorkbenchTaskService(ap)
    ap.workbench_task_service.runs = FakeRuns()
    ap.workbench_schedule_service = WorkbenchScheduleService(ap)
    yield ap
    await engine.dispose()


@pytest.fixture
def schedules(ap) -> WorkbenchScheduleService:
    return ap.workbench_schedule_service


async def new_schedule(schedules, who=EMPLOYEE, instruction='统计本周演示来料检验的合格率', schedule=None) -> dict:
    return await schedules.create(
        who, {'bot_uuid': BOT, 'instruction': instruction, 'schedule': schedule or WEEKDAYS_0900}
    )


async def stored(ap, schedule_uuid):
    return await ap.schedule_service.repository.get_task(WORKSPACE, schedule_uuid)


def context(row) -> ScheduledExecutionContext:
    return ScheduledExecutionContext(
        workspace_uuid=WORKSPACE,
        task_uuid=row.uuid,
        run_uuid=str(uuid.uuid4()),
        occurrence_key='occurrence',
        trigger_source='schedule',
        scheduled_for=datetime.datetime.now(datetime.UTC),
        timeout_seconds=row.timeout_seconds,
        action_type=row.action_type,
        action_spec=row.action_spec_json,
    )


def code_of(call) -> tuple[int, str]:
    with pytest.raises(WorkbenchError) as raised:
        call()
    return raised.value.status, raised.value.code


# -- preset times -------------------------------------------------------------------------------


@pytest.mark.parametrize(
    ('schedule', 'cron'),
    [
        ({'frequency': 'daily', 'time': '07:05'}, '5 7 * * *'),
        ({'frequency': 'weekdays', 'time': '09:00', 'weekdays': [6]}, '0 9 * * 1-5'),
        ({'frequency': 'weekly', 'time': '23:59', 'weekdays': [7, 1, 3, 1]}, '59 23 * * 1,3,7'),
    ],
)
def test_presets_become_cron_and_back(schedule, cron):
    assert to_cron(schedule) == cron
    back = from_cron(cron)
    assert (back['frequency'], back['time']) == (schedule['frequency'], schedule['time'])
    assert to_cron(back) == cron


@pytest.mark.parametrize(
    'schedule',
    [
        '*/1 * * * *',
        {'frequency': 'hourly', 'time': '09:00'},
        {'frequency': 'daily', 'time': '9:00'},
        {'frequency': 'daily', 'time': '24:00'},
        {'frequency': 'daily'},
        {'frequency': 'weekly', 'time': '09:00'},
        {'frequency': 'weekly', 'time': '09:00', 'weekdays': []},
        {'frequency': 'weekly', 'time': '09:00', 'weekdays': [0]},
        {'frequency': 'weekly', 'time': '09:00', 'weekdays': [True]},
        {'cron_expression': '* * * * *'},
    ],
)
def test_only_daily_or_longer_presets_are_accepted(schedule):
    assert code_of(lambda: to_cron(schedule)) == (400, 'bad_request')


# -- the employee's schedules -------------------------------------------------------------------


async def test_a_schedule_comes_with_its_own_task(ap, schedules):
    preview = await schedules.preview(EMPLOYEE, {'schedule': WEEKDAYS_0900})
    created = await new_schedule(schedules)

    assert created['schedule'] == {'frequency': 'weekdays', 'time': '09:00', 'weekdays': [1, 2, 3, 4, 5]}
    assert created['timezone'] == preview['timezone'] == TIMEZONE
    assert created['status'] == 'active' and created['bot_uuid'] == BOT
    assert created['next_run_at'] == preview['next_runs'][0] and len(preview['next_runs']) == 3
    task = await ap.workbench_task_service.get(EMPLOYEE, created['task_uuid'])
    assert task['title'] == '统计本周演示来料检验的合格率'

    row = await stored(ap, created['uuid'])
    assert (row.owner_type, row.owner_ref, row.action_type) == ('employee', 'demo-0001', 'workbench')
    assert row.action_spec_json == {
        'type': 'workbench',
        'task_uuid': created['task_uuid'],
        'bot_uuid': BOT,
        'instruction': '统计本周演示来料检验的合格率',
    }
    assert (row.cron_expression, row.timezone) == ('0 9 * * 1-5', TIMEZONE)
    # Only a run that outlives any Runner deadline the scheduler allows is stopped by the engine.
    assert row.timeout_seconds == TIMEOUT_SECONDS == 3600
    assert row.retry_policy_json == {'max_attempts': 0}


async def test_a_bot_that_is_not_assigned_cannot_be_scheduled(ap, schedules):
    ap.workbench_account_service.may_use.return_value = False

    with pytest.raises(WorkbenchError) as raised:
        await new_schedule(schedules)

    assert (raised.value.status, raised.value.code) == (403, 'not_assigned')
    assert await ap.schedule_service.repository.list_tasks(WORKSPACE) == []


async def test_bad_bodies_are_refused(schedules):
    for body in (None, {'instruction': 'x', 'schedule': WEEKDAYS_0900}, {'bot_uuid': BOT, 'schedule': WEEKDAYS_0900}):
        with pytest.raises(WorkbenchError) as raised:
            await schedules.create(EMPLOYEE, body)
        assert raised.value.code == 'bad_request'


async def test_employees_reach_only_their_own_schedules(schedules):
    mine = await new_schedule(schedules)

    assert (await schedules.list_schedules(COLLEAGUE)) == {'schedules': []}
    assert [item['uuid'] for item in (await schedules.list_schedules(EMPLOYEE))['schedules']] == [mine['uuid']]
    for call in (
        lambda: schedules.get(COLLEAGUE, mine['uuid']),
        lambda: schedules.update(COLLEAGUE, mine['uuid'], {'instruction': '演示'}),
        lambda: schedules.pause(COLLEAGUE, mine['uuid']),
        lambda: schedules.resume(COLLEAGUE, mine['uuid']),
        lambda: schedules.runs(COLLEAGUE, mine['uuid']),
        lambda: schedules.delete(COLLEAGUE, mine['uuid']),
        lambda: schedules.get(EMPLOYEE, str(uuid.uuid4())),
    ):
        with pytest.raises(WorkbenchError) as raised:
            await call()
        assert (raised.value.status, raised.value.code) == (404, 'schedule_not_found')
    assert (await schedules.get(EMPLOYEE, mine['uuid']))['status'] == 'active'


async def test_an_employee_has_at_most_ten_schedules(schedules):
    for index in range(MAX_SCHEDULES):
        await new_schedule(schedules, instruction=f'演示指令 {index}')

    with pytest.raises(WorkbenchError) as raised:
        await new_schedule(schedules)

    assert (raised.value.status, raised.value.code) == (409, 'schedule_limit')
    assert MAX_SCHEDULES == 10
    await new_schedule(schedules, who=COLLEAGUE)


async def test_change_pause_and_resume(ap, schedules):
    created = await new_schedule(schedules)

    changed = await schedules.update(
        EMPLOYEE, created['uuid'], {'schedule': {'frequency': 'weekly', 'time': '18:30', 'weekdays': [5]}}
    )
    assert changed['schedule'] == {'frequency': 'weekly', 'time': '18:30', 'weekdays': [5]}
    next_run = datetime.datetime.fromisoformat(changed['next_run_at']).astimezone(
        datetime.timezone(datetime.timedelta(hours=8))
    )
    assert (next_run.isoweekday(), next_run.hour, next_run.minute) == (5, 18, 30)

    paused = await schedules.pause(EMPLOYEE, created['uuid'])
    assert (paused['status'], paused['next_run_at']) == ('paused', None)
    # A paused schedule stays paused when its time changes.
    still_paused = await schedules.update(
        EMPLOYEE, created['uuid'], {'schedule': {'frequency': 'daily', 'time': '06:00'}}
    )
    assert (still_paused['status'], still_paused['next_run_at']) == ('paused', None)

    resumed = await schedules.resume(EMPLOYEE, created['uuid'])
    preview = await schedules.preview(EMPLOYEE, {'schedule': {'frequency': 'daily', 'time': '06:00'}})
    assert resumed['status'] == 'active' and resumed['next_run_at'] == preview['next_runs'][0]

    reworded = await schedules.update(EMPLOYEE, created['uuid'], {'instruction': '  汇总演示设备点检结果  '})
    assert reworded['instruction'] == '汇总演示设备点检结果' and reworded['task_uuid'] == created['task_uuid']
    for body in ({}, {'instruction': ' '}, {'schedule': '0 * * * *'}):
        with pytest.raises(WorkbenchError) as raised:
            await schedules.update(EMPLOYEE, created['uuid'], body)
        assert raised.value.code == 'bad_request'


async def test_deleting_a_schedule_keeps_its_task(ap, schedules):
    created = await new_schedule(schedules)

    assert await schedules.delete(EMPLOYEE, created['uuid']) == {'deleted': True}

    assert await stored(ap, created['uuid']) is None
    assert (await ap.workbench_task_service.get(EMPLOYEE, created['task_uuid']))['uuid'] == created['task_uuid']


async def test_deleting_a_task_deletes_only_its_schedules(ap, schedules):
    doomed = await new_schedule(schedules)
    kept = await new_schedule(schedules, instruction='演示保留')
    theirs = await new_schedule(schedules, who=COLLEAGUE)

    await schedules.delete_for_task(EMPLOYEE, doomed['task_uuid'])
    # Another employee's call never reaches this employee's rows.
    await schedules.delete_for_task(COLLEAGUE, kept['task_uuid'])

    assert await stored(ap, doomed['uuid']) is None
    assert await stored(ap, kept['uuid']) is not None
    assert await stored(ap, theirs['uuid']) is not None


async def test_the_admin_neither_lists_nor_counts_employee_schedules(ap, schedules):
    for index in range(MAX_SCHEDULES):
        await new_schedule(schedules, instruction=f'演示指令 {index}')
    reminder = await ap.schedule_service.repository.create_task(
        WORKSPACE,
        {
            'name': '演示提醒',
            'owner_type': 'conversation',
            'owner_ref': f'{BOT}:person_demo',
            'schedule_type': 'cron',
            'cron_expression': '0 9 * * *',
            'action_type': 'box_script',
            'action_spec_json': {'type': 'box_script', 'language': 'bash', 'script_body': 'echo demo'},
        },
    )
    ap.instance_config.data = {'system': {'limitation': {'max_scheduled_tasks': 1}}}
    admin_schedule = {
        'name': 'DEMO-admin',
        'schedule_type': 'cron',
        'cron_expression': '0 8 * * *',
        'action_spec': {'type': 'box_script', 'language': 'bash', 'script_body': 'echo demo'},
    }

    created = await ap.schedule_service.create_schedule(WORKSPACE, admin_schedule)

    listed = {row['uuid'] for row in await ap.schedule_service.list_schedules(WORKSPACE)}
    assert listed == {reminder.uuid, created['uuid']}
    employee_rows = await ap.schedule_service.list_schedules(WORKSPACE, owner_type='employee')
    assert len(employee_rows) == MAX_SCHEDULES
    # The quota still holds for the Workspace's own schedules.
    with pytest.raises(ValueError):
        await ap.schedule_service.create_schedule(WORKSPACE, admin_schedule)


async def test_the_admin_cannot_reach_an_employee_schedule(ap, schedules):
    target = (await new_schedule(schedules))['uuid']
    repository = ap.schedule_service.repository
    running = await repository.trigger_task(WORKSPACE, target)
    before = await stored(ap, target)
    admin = ap.schedule_service

    assert await admin.get_schedule(WORKSPACE, target) is None
    assert await admin.update_schedule(WORKSPACE, target, {'name': 'DEMO-taken'}) is None
    assert await admin.pause_schedule(WORKSPACE, target) is None
    assert await admin.resume_schedule(WORKSPACE, target) is None
    assert await admin.trigger_schedule(WORKSPACE, target) is None
    assert await admin.archive_schedule(WORKSPACE, target) is None
    assert await admin.delete_schedule(WORKSPACE, target) is False
    assert await admin.list_runs(WORKSPACE, target) == []
    assert await admin.cancel_run(WORKSPACE, target, running.uuid) is None

    after = await stored(ap, target)
    assert (after.name, after.status, after.enabled, after.manual_paused, after.schedule_version) == (
        before.name,
        before.status,
        before.enabled,
        before.manual_paused,
        before.schedule_version,
    )
    assert [(run.uuid, run.status) for run in await repository.list_runs(WORKSPACE, target)] == [
        (running.uuid, 'running')
    ]


# -- the executor -------------------------------------------------------------------------------


async def test_an_occurrence_sends_the_instruction_into_its_task(ap, schedules):
    created = await new_schedule(schedules)
    runs = ap.workbench_task_service.runs
    runs.frames = [
        {'kind': 'result', 'data': {'type': 'message.completed', 'run_id': 'run-7', 'sequence': 1}},
        {'kind': 'completed', 'data': {'run_id': 'run-7'}},
    ]

    result = await WorkbenchScheduledExecutor(ap).execute(context(await stored(ap, created['uuid'])))

    assert (result.status, result.agent_run_id) == ('completed', 'run-7')
    assert runs.sent == [('demo-0001', created['task_uuid'], BOT, '统计本周演示来料检验的合格率')]


async def test_a_failed_run_fails_the_occurrence(ap, schedules):
    created = await new_schedule(schedules)
    ap.workbench_task_service.runs.frames = [
        {'kind': 'result', 'data': {'type': 'run.failed', 'run_id': 'run-8', 'sequence': 1}},
        {'kind': 'error', 'code': 'runner_execution_failed', 'msg': 'failed'},
    ]

    result = await WorkbenchScheduledExecutor(ap).execute(context(await stored(ap, created['uuid'])))

    assert (result.status, result.error_bucket, result.status_reason) == (
        'failed',
        ErrorBucket.TEMPORARY_UNAVAILABLE,
        'runner_execution_failed',
    )


async def test_an_occurrence_runs_nothing_once_the_bot_is_unassigned(ap, schedules):
    created = await new_schedule(schedules)
    ap.workbench_account_service.may_use.return_value = False

    result = await WorkbenchScheduledExecutor(ap).execute(context(await stored(ap, created['uuid'])))

    assert (result.status, result.error_bucket, result.status_reason) == (
        'failed',
        ErrorBucket.PERMISSION_DENIED,
        'not_assigned',
    )
    assert ap.workbench_task_service.runs.sent == []


async def test_an_occurrence_runs_nothing_once_the_employee_has_no_account(ap, schedules):
    created = await new_schedule(schedules)
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.update(BizSystemEmployee).where(BizSystemEmployee.user_id == 'demo-0001').values(account_uuid=None)
        )

    result = await WorkbenchScheduledExecutor(ap).execute(context(await stored(ap, created['uuid'])))

    assert (result.error_bucket, result.status_reason) == (ErrorBucket.PERMISSION_DENIED, 'not_assigned')
    assert ap.workbench_task_service.runs.sent == []


async def test_an_occurrence_waits_its_turn_on_a_busy_or_missing_task(ap, schedules):
    created = await new_schedule(schedules)
    row = await stored(ap, created['uuid'])
    runs = ap.workbench_task_service.runs
    runs.refusal = WorkbenchError(409, 'task_busy', 'this task is still answering the previous message')

    busy = await WorkbenchScheduledExecutor(ap).execute(context(row))

    runs.refusal = None
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(sa.delete(WorkbenchTask))
    missing = await WorkbenchScheduledExecutor(ap).execute(context(row))

    assert (busy.error_bucket, busy.status_reason) == (ErrorBucket.TEMPORARY_UNAVAILABLE, 'task_busy')
    assert (missing.error_bucket, missing.status_reason) == (ErrorBucket.PERMANENT_INVALID, 'task_not_found')
    assert runs.sent == []


async def test_the_engine_giving_up_stops_the_run(ap, schedules):
    created = await new_schedule(schedules)
    runs = ap.workbench_task_service.runs
    runs.frames = []

    # The run never ends, so the timeout only has to outlast sending it, which a loaded CI host can stretch.
    with pytest.raises(asyncio.TimeoutError):
        await asyncio.wait_for(WorkbenchScheduledExecutor(ap).execute(context(await stored(ap, created['uuid']))), 1)

    assert runs.cancelled == [(WORKSPACE, 'demo-0001', created['task_uuid'])]


async def test_occurrences_over_the_cap_are_skipped(ap, schedules, monkeypatch):
    monkeypatch.setattr(workbench_schedule, 'MAX_RUNNING', 1)
    first = await new_schedule(schedules)
    second = await new_schedule(schedules, instruction='汇总本周演示设备的点检记录')
    runs = ap.workbench_task_service.runs
    runs.frames = []
    executor = WorkbenchScheduledExecutor(ap)

    async def first_sent():
        while not runs.sent:
            await asyncio.sleep(0.01)

    blocked = asyncio.create_task(executor.execute(context(await stored(ap, first['uuid']))))
    await asyncio.wait_for(first_sent(), 5)
    skipped = await executor.execute(context(await stored(ap, second['uuid'])))
    blocked.cancel()
    with pytest.raises(asyncio.CancelledError):
        await blocked
    runs.frames = [{'kind': 'completed', 'data': {'run_id': 'run-9'}}]
    freed = await executor.execute(context(await stored(ap, second['uuid'])))

    assert (skipped.status, skipped.error_bucket, skipped.status_reason) == (
        'skipped',
        ErrorBucket.SKIPPED,
        'employee_concurrency_limit',
    )
    assert freed.status == 'completed'
    assert [sent[1] for sent in runs.sent] == [first['task_uuid'], second['task_uuid']]


async def test_rows_of_other_owners_run_nothing(ap):
    row = await ap.schedule_service.repository.create_task(
        WORKSPACE,
        {
            'name': 'DEMO-admin',
            'owner_type': 'user',
            'schedule_type': 'cron',
            'cron_expression': '0 9 * * *',
            'action_type': 'workbench',
            'action_spec_json': {
                'type': 'workbench',
                'task_uuid': str(uuid.uuid4()),
                'bot_uuid': BOT,
                'instruction': '演示',
            },
        },
    )

    result = await WorkbenchScheduledExecutor(ap).execute(context(row))

    assert (result.error_bucket, result.status_reason) == (ErrorBucket.PERMANENT_INVALID, 'invalid_action_spec')
    assert ap.workbench_task_service.runs.sent == []


# -- routes -------------------------------------------------------------------------------------


HEADERS = {'Authorization': 'Bearer demo-token'}


@pytest.fixture
async def client(ap):
    app = quart.Quart(__name__)
    account = SimpleNamespace(uuid='account-demo-0001', user='demo@employee.invalid')
    ap.user_service = SimpleNamespace(get_authenticated_account=AsyncMock(return_value=account))
    ap.workbench_account_service.current_employee = AsyncMock(return_value=EMPLOYEE)
    router = WorkbenchScheduleRouterGroup(ap, app)
    await router.initialize()
    return app.test_client()


async def test_routes_serve_the_signed_in_employee(client):
    base = '/api/v1/workbench/schedules'
    body = {'bot_uuid': BOT, 'instruction': '演示指令', 'schedule': WEEKDAYS_0900}
    preview = await client.post(f'{base}/preview', headers=HEADERS, json={'schedule': WEEKDAYS_0900})
    created = (await (await client.post(base, headers=HEADERS, json=body)).get_json())['data']
    item = f'{base}/{created["uuid"]}'
    listed = await client.get(base, headers=HEADERS)
    got = await client.get(item, headers=HEADERS)
    changed = await client.patch(item, headers=HEADERS, json={'schedule': {'frequency': 'daily', 'time': '07:00'}})
    paused = await client.post(f'{item}/pause', headers=HEADERS)
    resumed = await client.post(f'{item}/resume', headers=HEADERS)
    runs = await client.get(f'{item}/runs', headers=HEADERS)
    deleted = await client.delete(item, headers=HEADERS)
    missing = await client.get(item, headers=HEADERS)
    bad = await client.post(base, headers=HEADERS, json={**body, 'schedule': '* * * * *'})

    assert (await preview.get_json())['data']['next_runs'][0] == created['next_run_at']
    assert [row['uuid'] for row in (await listed.get_json())['data']['schedules']] == [created['uuid']]
    assert (await got.get_json())['data']['instruction'] == '演示指令'
    assert (await changed.get_json())['data']['schedule']['frequency'] == 'daily'
    assert (await paused.get_json())['data']['status'] == 'paused'
    assert (await resumed.get_json())['data']['status'] == 'active'
    assert (await runs.get_json())['data'] == {'runs': []}
    assert (await deleted.get_json())['data'] == {'deleted': True}
    assert missing.status_code == 404 and (await missing.get_json())['code'] == 'schedule_not_found'
    assert bad.status_code == 400 and (await bad.get_json())['code'] == 'bad_request'
