"""Tasks of the employee workbench and their history.

A task is one conversation of one employee with one bot. Its messages run through
``WorkbenchRunService``; its history is read back from the run ledger and the transcript.
"""

from __future__ import annotations

import datetime
import json
import typing
import uuid

import sqlalchemy

from ....agent.runner.run_ledger_store import RunLedgerStore
from ....entity.persistence.transcript import Transcript
from ....entity.persistence.workbench import WorkbenchTask
from ....i18n import t
from ....platform.adapters.bizsystem.message_converter import transcript_text
from ....platform.adapters.bizsystem.types import MAX_TEXT_LENGTH
from .tenant import scope_statement
from .workbench_run import (
    CANCELLED_FRAME,
    WorkbenchError,
    WorkbenchRun,
    WorkbenchRunService,
    conversation_id,
    visible_frame,
)

if typing.TYPE_CHECKING:
    from .workbench_account import WorkbenchEmployee

MAX_TASKS = 200
TITLE_MAX_LENGTH = 100
AUTO_TITLE_LENGTH = 30
HISTORY_DEFAULT_LIMIT = 20
HISTORY_MAX_LIMIT = 50
# The ledger pages a run's events at most this many at a time.
EVENT_PAGE = 100

TASK_NOT_FOUND = (404, 'task_not_found', 'no task with this uuid')
NOT_ASSIGNED = (403, 'not_assigned', 'this bot is not assigned to the employee')


def _now() -> datetime.datetime:
    # Columns hold naive UTC, as everywhere else in the schema.
    return datetime.datetime.now(datetime.UTC).replace(tzinfo=None)


def _iso(value: datetime.datetime) -> str:
    return value.replace(tzinfo=datetime.UTC).isoformat()


def _task(row: typing.Mapping[str, typing.Any]) -> dict:
    return {
        'uuid': row['uuid'],
        'bot_uuid': row['bot_uuid'],
        'title': row['title'],
        'created_at': _iso(row['created_at']),
        'updated_at': _iso(row['updated_at']),
    }


def _replaces_content(message: typing.Any) -> bool:
    """Whether a delta sets the message text outright instead of appending to it."""
    if not isinstance(message, dict):
        return False
    if message.get('role') not in (None, '', 'assistant'):
        return False
    sequence = message.get('msg_sequence')
    return isinstance(message.get('all_content'), str) or (
        isinstance(sequence, (int, float)) and not isinstance(sequence, bool) and sequence > 0
    )


def _has_reasoning(message: typing.Any) -> bool:
    if not isinstance(message, dict):
        return False
    fields = message.get('provider_specific_fields') or {}
    return bool(fields.get('reasoning_content') or message.get('reasoning_content') or fields.get('thinking_blocks'))


def _message(frame: dict) -> typing.Any:
    data = frame['data']['data'] or {}
    chunk = data.get('chunk')
    return chunk if chunk is not None else data.get('message')


def history_frames(run: dict, events: list[dict]) -> list[dict]:
    """The frames of one finished or running run, as its live stream showed them.

    A delta followed by one that sets the whole text again is dropped: the workbench merges
    frames the way ``executionSteps`` does, so the later delta alone gives the same message.
    The earlier one is kept when it carries reasoning, which a later delta may only append to.
    """
    frames = [frame for frame in map(visible_frame, events) if frame is not None]
    kept = []
    for index, frame in enumerate(frames):
        following = frames[index + 1] if index + 1 < len(frames) else None
        if (
            frame['data']['type'] == 'message.delta'
            and following is not None
            and following['data']['type'] == 'message.delta'
            and _replaces_content(_message(following))
            and not _has_reasoning(_message(frame))
        ):
            continue
        kept.append(frame)

    status = run.get('status')
    if status == 'completed':
        kept.append({'kind': 'completed', 'data': {'run_id': run['run_id']}})
    elif status == 'cancelled':
        kept.append(dict(CANCELLED_FRAME))
    elif status in ('failed', 'timeout'):
        failures = [event for event in events if event.get('type') == 'run.failed']
        code = (failures[-1].get('data') or {}).get('code') if failures else None
        kept.append({'kind': 'error', 'code': code or 'runner_error', 'msg': t('Agent runner execution failed.')})
    return kept


class WorkbenchTaskService:
    """An employee's tasks: create, list, rename, delete, send, stop and read back."""

    def __init__(self, ap: typing.Any):
        self.ap = ap
        self.runs = WorkbenchRunService(ap)

    async def create(self, employee: WorkbenchEmployee, payload: typing.Any) -> dict:
        bot_uuid = payload.get('bot_uuid') if isinstance(payload, dict) else None
        if not isinstance(bot_uuid, str) or not bot_uuid:
            raise WorkbenchError(400, 'bad_request', 'bot_uuid is required')
        if not await self.ap.workbench_account_service.may_use(employee, bot_uuid):
            raise WorkbenchError(*NOT_ASSIGNED)
        now = _now()
        values = {
            'uuid': str(uuid.uuid4()),
            'workspace_uuid': employee.workspace_uuid,
            'user_id': employee.user_id,
            'bot_uuid': bot_uuid,
            'title': '',
            'created_at': now,
            'updated_at': now,
        }
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            await self.ap.persistence_mgr.execute_async(sqlalchemy.insert(WorkbenchTask).values(**values))
        return _task(values)

    async def list_tasks(self, employee: WorkbenchEmployee) -> dict:
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(WorkbenchTask)
                    .where(WorkbenchTask.user_id == employee.user_id)
                    .order_by(WorkbenchTask.updated_at.desc())
                    .limit(MAX_TASKS),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
            return {'tasks': [_task(row._mapping) for row in result.all()]}

    async def get(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        return _task(await self._owned(employee, task_uuid))

    async def rename(self, employee: WorkbenchEmployee, task_uuid: str, payload: typing.Any) -> dict:
        title = payload.get('title') if isinstance(payload, dict) else None
        title = title.strip() if isinstance(title, str) else ''
        if not 1 <= len(title) <= TITLE_MAX_LENGTH:
            raise WorkbenchError(400, 'bad_request', f'title must be 1 to {TITLE_MAX_LENGTH} characters')
        task = await self._owned(employee, task_uuid)
        await self._update(employee, task['uuid'], title=title)
        return {**_task(task), 'title': title}

    async def delete(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        task = await self._owned(employee, task_uuid)
        self.runs.cancel(employee.workspace_uuid, employee.user_id, task['uuid'])
        # Its transcript and runs stay for the admin's monitoring.
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.delete(WorkbenchTask).where(
                        WorkbenchTask.uuid == task['uuid'], WorkbenchTask.user_id == employee.user_id
                    ),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
        return {'deleted': True}

    async def cancel(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        task = await self._owned(employee, task_uuid)
        return {'cancelled': self.runs.cancel(employee.workspace_uuid, employee.user_id, task['uuid'])}

    async def send(self, employee: WorkbenchEmployee, task_uuid: str, payload: typing.Any) -> WorkbenchRun:
        """Start the run that answers one message of a task."""
        if not isinstance(payload, dict):
            raise WorkbenchError(400, 'bad_request', 'body must be a JSON object')
        text = payload.get('text')
        if not isinstance(text, str) or not text.strip():
            raise WorkbenchError(400, 'bad_request', 'text is required')
        if len(text) > MAX_TEXT_LENGTH:
            raise WorkbenchError(400, 'bad_request', f'text is longer than {MAX_TEXT_LENGTH} characters')
        text = text.strip()
        task = await self._owned(employee, task_uuid)
        if not await self.ap.workbench_account_service.may_use(employee, task['bot_uuid']):
            raise WorkbenchError(*NOT_ASSIGNED)

        async def on_start() -> None:
            await self._update(employee, task['uuid'], updated_at=_now())
            # Only the first message names the task; the employee may rename it later.
            await self._update(employee, task['uuid'], WorkbenchTask.title == '', title=text[:AUTO_TITLE_LENGTH])

        return await self.runs.send(employee, task['uuid'], task['bot_uuid'], text, on_start)

    async def history(self, employee: WorkbenchEmployee, task_uuid: str, before: str | None, limit: str | None) -> dict:
        """One page of the task's turns, newest page first and oldest turn first within it."""
        try:
            before_id = int(before) if before else None
            limit_value = int(limit) if limit else HISTORY_DEFAULT_LIMIT
        except ValueError:
            raise WorkbenchError(400, 'bad_request', 'before and limit must be integers') from None
        if not 1 <= limit_value <= HISTORY_MAX_LIMIT:
            raise WorkbenchError(400, 'bad_request', f'limit must be between 1 and {HISTORY_MAX_LIMIT}')
        task = await self._owned(employee, task_uuid)
        conversation = conversation_id(employee.user_id, task['uuid'])

        ledger = RunLedgerStore(self.ap.persistence_mgr.get_db_engine())
        runs, next_cursor, _, _ = await ledger.list_runs(
            conversation_id=conversation,
            workspace_id=employee.workspace_uuid,
            before_id=before_id,
            limit=limit_value,
        )
        texts = await self._texts(employee, conversation, [run['event_id'] for run in runs if run['event_id']])
        turns = []
        for run in reversed(runs):
            events = []
            after = None
            while True:
                page, after, _, has_more = await ledger.page_run_events(
                    run_id=run['run_id'], after_sequence=after, limit=EVENT_PAGE
                )
                events.extend(page)
                if not has_more:
                    break
            turns.append(
                {
                    'event_id': run['event_id'],
                    'text': texts.get(run['event_id'], ''),
                    'created_at': datetime.datetime.fromtimestamp(
                        run['created_at_ms'] / 1000, datetime.UTC
                    ).isoformat(),
                    'frames': history_frames(run, events),
                }
            )
        return {'turns': turns, 'next_before': str(next_cursor) if next_cursor is not None else None}

    async def _texts(self, employee: WorkbenchEmployee, conversation: str, event_ids: list[str]) -> dict[str, str]:
        """What the employee said to start each run, by the run's event id."""
        if not event_ids:
            return {}
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                sqlalchemy.select(Transcript.event_id, Transcript.content, Transcript.content_json).where(
                    Transcript.conversation_id == conversation,
                    Transcript.workspace_id == employee.workspace_uuid,
                    Transcript.role == 'user',
                    Transcript.event_id.in_(event_ids),
                )
            )
            rows = result.all()
        return {
            row.event_id: transcript_text(
                {'content': row.content, 'content_json': json.loads(row.content_json) if row.content_json else None}
            )
            for row in rows
        }

    async def _owned(self, employee: WorkbenchEmployee, task_uuid: str) -> typing.Any:
        """The employee's own task, or ``task_not_found`` for anything else."""
        try:
            task_uuid = str(uuid.UUID(task_uuid))
        except (TypeError, ValueError):
            raise WorkbenchError(*TASK_NOT_FOUND) from None
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(WorkbenchTask).where(
                        WorkbenchTask.uuid == task_uuid, WorkbenchTask.user_id == employee.user_id
                    ),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
            task = result.first()
        if task is None:
            raise WorkbenchError(*TASK_NOT_FOUND)
        return task._mapping

    async def _update(self, employee: WorkbenchEmployee, task_uuid: str, *conditions, **values) -> None:
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.update(WorkbenchTask)
                    .where(WorkbenchTask.uuid == task_uuid, WorkbenchTask.user_id == employee.user_id, *conditions)
                    .values(**values),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )


__all__ = ['WorkbenchTaskService', 'history_frames']
