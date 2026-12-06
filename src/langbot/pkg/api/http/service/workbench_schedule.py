"""Scheduled tasks of the employee workbench.

An employee's schedule sends one instruction into one of their workbench tasks at preset times.
It is a row of the shared scheduler owned by ``employee``/<user_id>, with a ``workbench`` action:
the scheduler engine fires it and ``WorkbenchScheduledExecutor`` sends the instruction as an
ordinary message of the task. A scheduled run has no business system identity, as no business
system page is open to vouch for the employee.
"""

from __future__ import annotations

import asyncio
import datetime
import re
import typing

import sqlalchemy

from ....entity.persistence.bizsystem import BizSystemEmployee
from ....i18n.workspace import get_workspace_timezone
from ....platform.adapters.bizsystem.types import MAX_TEXT_LENGTH
from ....schedule.parser import ScheduleSpec
from ....schedule.schemas import WorkbenchActionSpec
from ....schedule.spi import ErrorBucket, ScheduledExecutionContext, ScheduledExecutionResult
from .tenant import scope_statement
from .workbench_account import WorkbenchEmployee
from .workbench_run import FINAL_KINDS, WorkbenchError
from .workbench_task import AUTO_TITLE_LENGTH

OWNER_TYPE = 'employee'
ACTION_TYPE = 'workbench'
MAX_SCHEDULES = 10
PREVIEW_COUNT = 3
RUNS_LIMIT = 20
# The engine cancels an action after the task's timeout. A run ends by its own Runner deadline,
# which an admin may change after the schedule is made, so the engine waits as long as it allows
# and only stops a run that outlives that.
TIMEOUT_SECONDS = 3600
# Employee runs take no Workspace slot (``execution_lease.UNCOUNTED_OWNER_TYPES``). This cap on the
# scheduled ones a process runs at once keeps them from filling the engine's execution pool, which
# every Workspace's schedules share; an occurrence over it is skipped, not queued.
MAX_RUNNING = 16
FREQUENCIES = ('daily', 'weekdays', 'weekly')
TIME_PATTERN = re.compile(r'([01]\d|2[0-3]):([0-5]\d)')
WEEKDAYS = '1-5'

SCHEDULE_NOT_FOUND = (404, 'schedule_not_found', 'no schedule with this uuid')
# How the scheduler files each refusal of the task service; any other one may pass by itself.
REFUSAL_BUCKETS = {
    'not_assigned': ErrorBucket.PERMISSION_DENIED,
    'task_not_found': ErrorBucket.PERMANENT_INVALID,
}


def _bad_request(message: str) -> WorkbenchError:
    return WorkbenchError(400, 'bad_request', message)


def _iso(value: datetime.datetime | None) -> str | None:
    if value is None:
        return None
    if value.tzinfo is None:
        # Columns hold naive UTC.
        value = value.replace(tzinfo=datetime.UTC)
    return value.astimezone(datetime.UTC).isoformat()


def to_cron(schedule: typing.Any) -> str:
    """The cron expression of a preset schedule; raw cron and shorter intervals are not accepted."""
    if not isinstance(schedule, dict):
        raise _bad_request('schedule must be an object')
    frequency = schedule.get('frequency')
    time_value = schedule.get('time')
    match = TIME_PATTERN.fullmatch(time_value) if isinstance(time_value, str) else None
    if frequency not in FREQUENCIES or match is None:
        raise _bad_request('schedule needs a frequency of daily, weekdays or weekly and a time as HH:MM')
    if frequency == 'daily':
        days = '*'
    elif frequency == 'weekdays':
        days = WEEKDAYS
    else:
        weekdays = schedule.get('weekdays')
        if (
            not isinstance(weekdays, list)
            or not weekdays
            or any(type(day) is not int or not 1 <= day <= 7 for day in weekdays)
        ):
            raise _bad_request('a weekly schedule needs weekdays from 1 (Monday) to 7 (Sunday)')
        days = ','.join(str(day) for day in sorted(set(weekdays)))
    return f'{int(match[2])} {int(match[1])} * * {days}'


def from_cron(expression: str) -> dict:
    """The preset schedule ``to_cron`` made ``expression`` from."""
    minute, hour, _, _, days = expression.split()
    time_value = f'{int(hour):02d}:{int(minute):02d}'
    if days == '*':
        return {'frequency': 'daily', 'time': time_value, 'weekdays': [1, 2, 3, 4, 5, 6, 7]}
    if days == WEEKDAYS:
        return {'frequency': 'weekdays', 'time': time_value, 'weekdays': [1, 2, 3, 4, 5]}
    return {'frequency': 'weekly', 'time': time_value, 'weekdays': [int(day) for day in days.split(',')]}


def _instruction(value: typing.Any) -> str:
    text = value.strip() if isinstance(value, str) else ''
    if not text or len(text) > MAX_TEXT_LENGTH:
        raise _bad_request(f'instruction must be 1 to {MAX_TEXT_LENGTH} characters')
    return text


def _schedule(row: typing.Any) -> dict:
    action = row.action_spec_json or {}
    return {
        'uuid': row.uuid,
        'task_uuid': action.get('task_uuid'),
        'bot_uuid': action.get('bot_uuid'),
        'instruction': action.get('instruction'),
        'schedule': from_cron(row.cron_expression),
        'timezone': row.timezone,
        'status': row.status,
        'next_run_at': _iso(row.next_run_at),
        'last_run_at': _iso(row.last_run_at),
        'last_run_status': row.last_run_status,
        'created_at': _iso(row.created_at),
    }


def _run(row: typing.Any) -> dict:
    # The error text may come from a Runner; the employee gets only the reason code.
    return {
        'uuid': row.uuid,
        'scheduled_for': _iso(row.scheduled_for),
        'started_at': _iso(row.started_at),
        'finished_at': _iso(row.finished_at),
        'status': row.status,
        'status_reason': row.status_reason,
    }


class WorkbenchScheduleService:
    """An employee's schedules: create, list, change, pause, resume, delete and read their runs.

    Rows are written and read through the scheduler repository, filtered by owner, as chat
    reminders are; the Workspace's own schedule API neither lists nor counts them.
    """

    def __init__(self, ap: typing.Any):
        self.ap = ap

    @property
    def repository(self) -> typing.Any:
        return self.ap.schedule_service.repository

    async def list_schedules(self, employee: WorkbenchEmployee) -> dict:
        rows = sorted(await self._rows(employee), key=lambda row: row.created_at, reverse=True)
        return {'schedules': [_schedule(row) for row in rows]}

    async def preview(self, employee: WorkbenchEmployee, payload: typing.Any) -> dict:
        cron = to_cron(payload.get('schedule') if isinstance(payload, dict) else None)
        timezone = await get_workspace_timezone(self.ap, employee.workspace_uuid)
        runs = ScheduleSpec('cron', cron_expression=cron, timezone=timezone).preview_next_runs(PREVIEW_COUNT)
        return {'next_runs': [_iso(value) for value in runs], 'timezone': timezone}

    async def create(self, employee: WorkbenchEmployee, payload: typing.Any) -> dict:
        """A new schedule, with the new task its instruction goes into."""
        if not isinstance(payload, dict):
            raise _bad_request('body must be a JSON object')
        bot_uuid = payload.get('bot_uuid')
        if not isinstance(bot_uuid, str) or not bot_uuid:
            raise _bad_request('bot_uuid is required')
        instruction = _instruction(payload.get('instruction'))
        cron = to_cron(payload.get('schedule'))
        if len(await self._rows(employee)) >= MAX_SCHEDULES:
            raise WorkbenchError(409, 'schedule_limit', f'an employee may have at most {MAX_SCHEDULES} schedules')

        tasks = self.ap.workbench_task_service
        # Creating the task checks that the bot is assigned to the employee.
        task = await tasks.create(employee, {'bot_uuid': bot_uuid})
        title = instruction[:AUTO_TITLE_LENGTH]
        await tasks.rename(employee, task['uuid'], {'title': title})
        values = self.ap.schedule_service._schedule_values(
            {
                'name': title,
                'schedule_type': 'cron',
                'cron_expression': cron,
                'timezone': await get_workspace_timezone(self.ap, employee.workspace_uuid),
                'timeout_seconds': TIMEOUT_SECONDS,
                'action_spec': {
                    'type': ACTION_TYPE,
                    'task_uuid': task['uuid'],
                    'bot_uuid': bot_uuid,
                    'instruction': instruction,
                },
            }
        )
        values.update(owner_type=OWNER_TYPE, owner_ref=employee.user_id, owner_key=None)
        return _schedule(await self.repository.create_task(employee.workspace_uuid, values))

    async def get(self, employee: WorkbenchEmployee, schedule_uuid: str) -> dict:
        return _schedule(await self._owned(employee, schedule_uuid))

    async def update(self, employee: WorkbenchEmployee, schedule_uuid: str, payload: typing.Any) -> dict:
        """Change the instruction, the time, or both; the task and the time zone stay."""
        if not isinstance(payload, dict) or not {'instruction', 'schedule'} & payload.keys():
            raise _bad_request('body must change instruction or schedule')
        changes: dict[str, typing.Any] = {}
        instruction = _instruction(payload['instruction']) if 'instruction' in payload else None
        cron = to_cron(payload['schedule']) if 'schedule' in payload else None
        row = await self._owned(employee, schedule_uuid)
        if instruction is not None:
            changes['action_spec_json'] = WorkbenchActionSpec.model_validate(
                {**row.action_spec_json, 'instruction': instruction}
            ).model_dump(mode='json')
        if cron is not None:
            changes['cron_expression'] = cron
            if not row.manual_paused:
                changes['next_run_at'] = self._next_run(cron, row.timezone)
        row = await self.repository.update_task(employee.workspace_uuid, row.uuid, changes)
        return _schedule(row)

    async def delete(self, employee: WorkbenchEmployee, schedule_uuid: str) -> dict:
        """Delete a schedule; its task and the turns it added stay."""
        row = await self._owned(employee, schedule_uuid)
        await self.repository.delete_task(employee.workspace_uuid, row.uuid)
        return {'deleted': True}

    async def delete_for_task(self, employee: WorkbenchEmployee, task_uuid: str) -> None:
        """Delete the employee's schedules that send into a task, as the task is deleted."""
        for row in await self._rows(employee):
            if (row.action_spec_json or {}).get('task_uuid') == task_uuid:
                await self.repository.delete_task(employee.workspace_uuid, row.uuid)

    async def pause(self, employee: WorkbenchEmployee, schedule_uuid: str) -> dict:
        row = await self._owned(employee, schedule_uuid)
        return _schedule(await self.repository.pause_task(employee.workspace_uuid, row.uuid))

    async def resume(self, employee: WorkbenchEmployee, schedule_uuid: str) -> dict:
        row = await self._owned(employee, schedule_uuid)
        next_run_at = self._next_run(row.cron_expression, row.timezone)
        return _schedule(await self.repository.resume_task(employee.workspace_uuid, row.uuid, next_run_at=next_run_at))

    async def runs(self, employee: WorkbenchEmployee, schedule_uuid: str) -> dict:
        """The schedule's latest runs, newest first."""
        row = await self._owned(employee, schedule_uuid)
        runs = await self.repository.list_runs(employee.workspace_uuid, row.uuid, limit=RUNS_LIMIT)
        return {'runs': [_run(run) for run in runs]}

    @staticmethod
    def _next_run(cron: str, timezone: str) -> datetime.datetime | None:
        return ScheduleSpec('cron', cron_expression=cron, timezone=timezone).next_run(
            datetime.datetime.now(datetime.UTC)
        )

    async def _rows(self, employee: WorkbenchEmployee) -> list[typing.Any]:
        rows = await self.repository.list_tasks(employee.workspace_uuid)
        return [row for row in rows if row.owner_type == OWNER_TYPE and row.owner_ref == employee.user_id]

    async def _owned(self, employee: WorkbenchEmployee, schedule_uuid: str) -> typing.Any:
        """The employee's own schedule, or ``schedule_not_found`` for anything else."""
        row = await self.repository.get_task(employee.workspace_uuid, schedule_uuid)
        if row is None or row.owner_type != OWNER_TYPE or row.owner_ref != employee.user_id:
            raise WorkbenchError(*SCHEDULE_NOT_FOUND)
        return row


class WorkbenchScheduledExecutor:
    """Runs one occurrence of an employee's schedule and waits for the run to end.

    The task service refuses the run, starting nothing, when the employee no longer has the bot
    (``not_assigned``), the task is gone (``task_not_found``) or still answering (``task_busy``).
    With ``MAX_RUNNING`` occurrences already running in this process, the occurrence is skipped
    (``employee_concurrency_limit``).
    """

    def __init__(self, ap: typing.Any):
        self.ap = ap
        self.running = 0

    async def execute(self, context: ScheduledExecutionContext) -> ScheduledExecutionResult:
        try:
            spec = WorkbenchActionSpec.model_validate(context.action_spec)
        except ValueError as exc:
            return ScheduledExecutionResult.failure(
                ErrorBucket.PERMANENT_INVALID, reason='invalid_action_spec', error_message=str(exc)
            )
        row = await self.ap.schedule_service.repository.get_task(context.workspace_uuid, context.task_uuid)
        # Only the workbench writes employee-owned rows; any other owner names no employee.
        if row is None or row.owner_type != OWNER_TYPE:
            return ScheduledExecutionResult.failure(ErrorBucket.PERMANENT_INVALID, reason='invalid_action_spec')
        employee = await self._employee(context.workspace_uuid, row.owner_ref)
        if employee is None:
            return ScheduledExecutionResult.failure(ErrorBucket.PERMISSION_DENIED, reason='not_assigned')

        # No await between the check and the count, so concurrent occurrences cannot both pass.
        if self.running >= MAX_RUNNING:
            return ScheduledExecutionResult.failure(ErrorBucket.SKIPPED, reason='employee_concurrency_limit')
        self.running += 1
        try:
            return await self._send(employee, spec)
        finally:
            self.running -= 1

    async def _send(self, employee: WorkbenchEmployee, spec: WorkbenchActionSpec) -> ScheduledExecutionResult:
        """Send the instruction and wait for its run to end."""
        tasks = self.ap.workbench_task_service
        try:
            stream = await tasks.send(employee, spec.task_uuid, {'text': spec.instruction})
        except WorkbenchError as exc:
            return ScheduledExecutionResult.failure(
                REFUSAL_BUCKETS.get(exc.code, ErrorBucket.TEMPORARY_UNAVAILABLE),
                reason=exc.code,
                error_message=exc.message,
            )
        try:
            frame = await stream.next()
            while frame['kind'] not in FINAL_KINDS:
                frame = await stream.next()
        except asyncio.CancelledError:
            # The engine's timeout or a cancel from the admin ends the occurrence: stop its run too.
            tasks.runs.cancel(employee.workspace_uuid, employee.user_id, spec.task_uuid)
            raise
        finally:
            stream.close()
        if frame['kind'] == 'completed':
            return ScheduledExecutionResult.success(agent_run_id=frame['data'].get('run_id'))
        return ScheduledExecutionResult.failure(
            ErrorBucket.TEMPORARY_UNAVAILABLE, reason=frame.get('code') or 'runner_error'
        )

    async def _employee(self, workspace_uuid: str, user_id: str) -> WorkbenchEmployee | None:
        """The employee, while they still have a workbench account."""
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            row = (
                await self.ap.persistence_mgr.execute_async(
                    scope_statement(
                        sqlalchemy.select(BizSystemEmployee.user_name).where(
                            BizSystemEmployee.user_id == user_id, BizSystemEmployee.account_uuid.is_not(None)
                        ),
                        BizSystemEmployee,
                        workspace_uuid,
                    )
                )
            ).first()
        if row is None:
            return None
        return WorkbenchEmployee(workspace_uuid=workspace_uuid, user_id=user_id, user_name=row.user_name)


__all__ = ['WorkbenchScheduleService', 'WorkbenchScheduledExecutor', 'from_cron', 'to_cron']
