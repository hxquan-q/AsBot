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
from ....entity.persistence.agent_run import AgentRun
from ....entity.persistence.artifact import Artifact, ArtifactReference
from ....entity.persistence.bizsystem import BizSystemEmployee
from ....entity.persistence.bot import Bot
from ....entity.persistence.monitoring import MonitoringFeedback
from ....entity.persistence.transcript import Transcript
from ....entity.persistence.workbench import WorkbenchTask
from ....i18n import t
from ....platform.adapters.bizsystem.message_converter import transcript_text
from ....platform.adapters.bizsystem.types import MAX_TEXT_LENGTH
from ..context import ExecutionContext, PrincipalContext, PrincipalType
from .tenant import TenantContext, require_workspace_uuid, scope_statement
from .workbench_account import WorkbenchEmployee
from .workbench_run import (
    ARTIFACT_HOLDER,
    CANCELLED_FRAME,
    WorkbenchError,
    WorkbenchFile,
    WorkbenchRunService,
    WorkbenchStream,
    artifact_item,
    conversation_id,
    visible_frame,
)

MAX_TASKS = 200
MAX_ARTIFACTS = 200
TITLE_MAX_LENGTH = 100
AUTO_TITLE_LENGTH = 30
HISTORY_DEFAULT_LIMIT = 20
HISTORY_MAX_LIMIT = 50
# The ledger pages a run's events at most this many at a time.
EVENT_PAGE = 100

MAX_FILES = 5
# Upstream caps a request body at 10 MiB (``MAX_FILE_SIZE`` of the HTTP controller); 64 KiB of it
# is left for the text and the form around the files.
MAX_FILES_BYTES = 10 * 1024 * 1024 - 64 * 1024
# What an employee may say of a reply, as the monitoring feedback types; ``none`` takes it back.
FEEDBACK_TYPES = {'like': 1, 'dislike': 2, 'none': 3}
FEEDBACK_VALUES = {1: 'like', 2: 'dislike'}
# The types of the extensions an uploaded picture may have; mimetypes knows no .webp without a
# system mime.types that lists it.
AVATAR_TYPES = {'png': 'image/png', 'jpg': 'image/jpeg', 'jpeg': 'image/jpeg', 'gif': 'image/gif', 'webp': 'image/webp'}

TASK_NOT_FOUND = (404, 'task_not_found', 'no task with this uuid')
ARTIFACT_NOT_FOUND = (404, 'artifact_not_found', 'the task holds no file with this id')
RUN_NOT_FOUND = (404, 'run_not_found', 'the task has no run with this id')
NOT_ASSIGNED = (403, 'not_assigned', 'this bot is not assigned to the employee')
AVATAR_NOT_FOUND = (404, 'avatar_not_found', 'the bot has no uploaded picture')
TOO_MANY_FILES = (400, 'too_many_files', f'at most {MAX_FILES} files go with one message')
FILE_TOO_LARGE = (413, 'file_too_large', f'the files of one message take at most {MAX_FILES_BYTES} bytes')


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


def _valid_file_name(name: str) -> bool:
    """The rule the artifact store holds file names to, as a run's input file becomes one."""
    return (
        0 < len(name) <= 255
        and name not in {'.', '..'}
        and not any(c in name for c in '/\\')
        and not any(ord(c) < 32 or ord(c) == 127 for c in name)
    )


def _check_files(files: typing.Sequence[WorkbenchFile]) -> None:
    if len(files) > MAX_FILES:
        raise WorkbenchError(*TOO_MANY_FILES)
    if sum(len(file.content) for file in files) > MAX_FILES_BYTES:
        raise WorkbenchError(*FILE_TOO_LARGE)
    if not all(_valid_file_name(file.name) for file in files):
        raise WorkbenchError(400, 'bad_request', 'a file name is empty, too long or has a path or control character')


def said(row: typing.Any) -> dict:
    """What the employee sent to start a run: the text and the files, from its transcript row."""
    refs = json.loads(row.attachment_refs_json) if row.attachment_refs_json else []
    content_json = json.loads(row.content_json) if row.content_json else None
    if refs and content_json and isinstance(content_json.get('content'), list):
        # The input has one attachment marker per file after the text; the text is what was typed.
        content_json = {**content_json, 'content': content_json['content'][: -len(refs)]}
    return {
        'text': transcript_text({'content': row.content, 'content_json': content_json}),
        'attachments': [{key: ref.get(key) for key in ('name', 'mime_type', 'size')} for ref in refs],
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


def replay_frames(events: list[dict]) -> list[dict]:
    """The result frames of a run's recorded events, merging to what its live stream showed.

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
    return kept


def run_status(status: str | None, running: bool) -> str | None:
    """A task's status in the list, from its latest run.

    A run the ledger still has unfinished while no run is in progress was cut off by a restart.
    """
    if running:
        return 'running'
    if status is None or status in ('completed', 'failed', 'cancelled'):
        return status
    return 'failed'


# Ledger statuses of a run that has ended.
TERMINAL_RUN_STATUSES = frozenset({'completed', 'failed', 'cancelled', 'timeout'})


def history_frames(run: dict, events: list[dict]) -> list[dict]:
    """The frames of one finished or running run, as its live stream showed them."""
    kept = replay_frames(events)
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
            'read_at': now,
        }
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            await self.ap.persistence_mgr.execute_async(sqlalchemy.insert(WorkbenchTask).values(**values))
        return _task(values)

    async def list_tasks(self, employee: WorkbenchEmployee) -> dict:
        """The employee's tasks, pinned ones first, then newest first, each with its latest run."""
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(WorkbenchTask)
                    .where(WorkbenchTask.user_id == employee.user_id)
                    .order_by(WorkbenchTask.pinned_at.is_(None), WorkbenchTask.updated_at.desc())
                    .limit(MAX_TASKS),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
            rows = [row._mapping for row in result.all()]
        tasks = [_task(row) for row in rows]
        latest = await self._latest_runs(employee, [task['uuid'] for task in tasks])
        for task, row in zip(tasks, rows):
            status, created_at, finished_at = latest.get(task['uuid'], (None, None, None))
            running = self.runs.current(employee.workspace_uuid, employee.user_id, task['uuid']) is not None
            task['status'] = run_status(status, running)
            task['last_run_at'] = _iso(created_at) if created_at is not None else None
            task['pinned'] = row['pinned_at'] is not None
            # A reply that ended after the employee last opened the task, a scheduled one included.
            task['unread'] = (
                not running and finished_at is not None and row['read_at'] is not None and finished_at > row['read_at']
            )
        return {'tasks': tasks}

    async def _latest_runs(
        self, employee: WorkbenchEmployee, task_uuids: list[str]
    ) -> dict[str, tuple[str, datetime.datetime, datetime.datetime | None]]:
        """The status, start and end of each task's latest run, by task, in one query."""
        if not task_uuids:
            return {}
        conversations = {conversation_id(employee.user_id, task_uuid): task_uuid for task_uuid in task_uuids}
        # agent_run has no row-level security: the Workspace condition is what keeps runs apart,
        # and the query runs outside the tenant scope, as the run ledger reads do.
        latest = (
            sqlalchemy.select(sqlalchemy.func.max(AgentRun.id).label('id'))
            .where(
                AgentRun.workspace_id == employee.workspace_uuid,
                AgentRun.conversation_id.in_(list(conversations)),
            )
            .group_by(AgentRun.conversation_id)
            .subquery()
        )
        result = await self.ap.persistence_mgr.execute_async(
            sqlalchemy.select(
                AgentRun.conversation_id, AgentRun.status, AgentRun.created_at, AgentRun.finished_at
            ).join(latest, AgentRun.id == latest.c.id)
        )
        return {
            conversations[row.conversation_id]: (row.status, row.created_at, row.finished_at) for row in result.all()
        }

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

    async def pin(self, employee: WorkbenchEmployee, task_uuid: str, pinned: bool) -> dict:
        """Pin the task to the top of the list or unpin it; its last activity stays as it is."""
        task = await self._owned(employee, task_uuid)
        await self._update(employee, task['uuid'], pinned_at=_now() if pinned else None)
        return {'pinned': pinned}

    async def mark_read(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        """The employee has seen the task's replies so far."""
        task = await self._owned(employee, task_uuid)
        await self._update(employee, task['uuid'], read_at=_now())
        return {'unread': False}

    async def delete(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        task = await self._owned(employee, task_uuid)
        # Its schedules go first, so none fires into the task once its run is stopped.
        await self.ap.workbench_schedule_service.delete_for_task(employee, task['uuid'])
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
        # The task is gone, so are its files: those nothing else holds are collected next.
        await self.ap.artifact_service.release_holder(
            await self._execution_context(employee), holder_type=ARTIFACT_HOLDER, holder_id=task['uuid']
        )
        return {'deleted': True}

    async def list_artifacts(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        """The files the task holds, newest first."""
        task = await self._owned(employee, task_uuid)
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(Artifact.__table__)
                    .join(
                        ArtifactReference,
                        sqlalchemy.and_(
                            ArtifactReference.workspace_uuid == Artifact.workspace_uuid,
                            ArtifactReference.artifact_id == Artifact.id,
                        ),
                    )
                    .where(
                        ArtifactReference.holder_type == ARTIFACT_HOLDER,
                        ArtifactReference.holder_id == task['uuid'],
                        Artifact.deleted_at.is_(None),
                    )
                    .order_by(Artifact.created_at.desc(), Artifact.id.desc()),
                    Artifact,
                    employee.workspace_uuid,
                )
            )
            rows = result.mappings().all()
        return {
            'artifacts': [
                artifact_item({**row, 'created_at': _iso(row['created_at'])}, row['owner_id']) for row in rows
            ]
        }

    async def list_all_artifacts(self, employee: WorkbenchEmployee) -> dict:
        """The files all of the employee's tasks hold, newest first, each naming its task, in one query."""
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    scope_statement(
                        sqlalchemy.select(
                            Artifact.__table__,
                            WorkbenchTask.uuid.label('task_uuid'),
                            WorkbenchTask.title.label('task_title'),
                        )
                        .join(
                            ArtifactReference,
                            sqlalchemy.and_(
                                ArtifactReference.workspace_uuid == Artifact.workspace_uuid,
                                ArtifactReference.artifact_id == Artifact.id,
                            ),
                        )
                        .join(
                            WorkbenchTask,
                            sqlalchemy.and_(
                                WorkbenchTask.workspace_uuid == ArtifactReference.workspace_uuid,
                                WorkbenchTask.uuid == ArtifactReference.holder_id,
                            ),
                        )
                        .where(
                            ArtifactReference.holder_type == ARTIFACT_HOLDER,
                            WorkbenchTask.user_id == employee.user_id,
                            Artifact.deleted_at.is_(None),
                        )
                        .order_by(Artifact.created_at.desc(), Artifact.id.desc())
                        .limit(MAX_ARTIFACTS),
                        Artifact,
                        employee.workspace_uuid,
                    ),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
            rows = result.mappings().all()
        return {
            'artifacts': [
                {
                    **artifact_item({**row, 'created_at': _iso(row['created_at'])}, row['owner_id']),
                    'task_uuid': row['task_uuid'],
                    'task_title': row['task_title'],
                }
                for row in rows
            ]
        }

    async def artifact_content(self, employee: WorkbenchEmployee, task_uuid: str, artifact_id: str) -> dict:
        """One file the task holds: ``metadata`` and ``content`` bytes."""
        task = await self._owned(employee, task_uuid)
        try:
            return await self.ap.artifact_service.read_business(
                await self._execution_context(employee),
                artifact_id,
                holder_type=ARTIFACT_HOLDER,
                holder_id=task['uuid'],
            )
        except FileNotFoundError:
            raise WorkbenchError(*ARTIFACT_NOT_FOUND) from None

    async def _execution_context(self, employee: WorkbenchEmployee) -> ExecutionContext:
        """The trusted context the workbench reads and releases a task's files and records feedback in."""
        binding = await self.ap.workspace_service.get_execution_binding(employee.workspace_uuid)
        return ExecutionContext(
            instance_uuid=binding.instance_uuid,
            workspace_uuid=binding.workspace_uuid,
            placement_generation=binding.placement_generation,
            trigger_principal=PrincipalContext(PrincipalType.SYSTEM),
        )

    async def cancel(self, employee: WorkbenchEmployee, task_uuid: str) -> dict:
        task = await self._owned(employee, task_uuid)
        return {'cancelled': self.runs.cancel(employee.workspace_uuid, employee.user_id, task['uuid'])}

    async def send(
        self,
        employee: WorkbenchEmployee,
        task_uuid: str,
        payload: typing.Any,
        files: typing.Sequence[WorkbenchFile] = (),
    ) -> WorkbenchStream:
        """Start the run that answers one message of a task: its text and the files sent with it."""
        if not isinstance(payload, dict):
            raise WorkbenchError(400, 'bad_request', 'body must be a JSON object')
        text = payload.get('text', '')
        if not isinstance(text, str) or not (text.strip() or files):
            raise WorkbenchError(400, 'bad_request', 'text or a file is required')
        if len(text) > MAX_TEXT_LENGTH:
            raise WorkbenchError(400, 'bad_request', f'text is longer than {MAX_TEXT_LENGTH} characters')
        text = text.strip()
        _check_files(files)
        task = await self._owned(employee, task_uuid)
        if not await self.ap.workbench_account_service.may_use(employee, task['bot_uuid']):
            raise WorkbenchError(*NOT_ASSIGNED)

        async def on_start() -> None:
            if not await self._update(employee, task['uuid'], updated_at=_now()):
                # Deleted while the run was being prepared: answer nothing into a task that is gone.
                raise WorkbenchError(*TASK_NOT_FOUND)
            # Only the first message names the task, by its file when it has no text; the employee
            # may rename it later.
            title = (text or files[0].name)[:AUTO_TITLE_LENGTH]
            await self._update(employee, task['uuid'], WorkbenchTask.title == '', title=title)

        return await self.runs.send(employee, task['uuid'], task['bot_uuid'], text, on_start, *files)

    async def capabilities(self, employee: WorkbenchEmployee, bot_uuid: str) -> dict:
        """What a run of the bot may use, and the employee's tokens on it this month."""
        if not await self.ap.workbench_account_service.may_use(employee, bot_uuid):
            raise WorkbenchError(*NOT_ASSIGNED)
        return {
            **await self.runs.capabilities(employee, bot_uuid),
            'month_tokens': await self.ap.workbench_usage_service.month_tokens(employee, bot_uuid),
        }

    async def avatar(self, employee: WorkbenchEmployee, bot_uuid: str) -> dict:
        """The uploaded picture of a bot the employee may use: ``content`` bytes and ``mime_type``.

        Employees cannot read /api/v1/files/image, so this is how the workbench shows it.
        """
        bots = await self.ap.workbench_account_service.usable_bots(employee)
        bot = next((bot for bot in bots if bot['uuid'] == bot_uuid), None)
        if bot is None:
            raise WorkbenchError(*NOT_ASSIGNED)
        avatar = bot['avatar'] or ''
        if not avatar.startswith('image:'):
            raise WorkbenchError(*AVATAR_NOT_FOUND)
        key = avatar.removeprefix('image:')
        content = await self.ap.storage_mgr.resolve_public_object(key, expected_owner_type='upload_image')
        if content is None:
            raise WorkbenchError(*AVATAR_NOT_FOUND)
        return {'content': content, 'mime_type': AVATAR_TYPES[key.rsplit('.', 1)[1]]}

    async def feedback(self, employee: WorkbenchEmployee, task_uuid: str, payload: typing.Any) -> dict:
        """Like or dislike the reply of one of the task's runs, or take that back.

        It is the Workspace's monitoring feedback on the run, so the admin sees it there too.
        """
        run_id = payload.get('run_id') if isinstance(payload, dict) else None
        value = payload.get('value') if isinstance(payload, dict) else None
        if not isinstance(run_id, str) or not run_id or value not in FEEDBACK_TYPES:
            raise WorkbenchError(400, 'bad_request', 'run_id and a value of like, dislike or none are required')
        task = await self._owned(employee, task_uuid)
        conversation = conversation_id(employee.user_id, task['uuid'])
        # Outside the tenant scope, as the run ledger reads: the Workspace condition keeps runs apart.
        found = await self.ap.persistence_mgr.execute_async(
            sqlalchemy.select(AgentRun.run_id).where(
                AgentRun.run_id == run_id,
                AgentRun.workspace_id == employee.workspace_uuid,
                AgentRun.conversation_id == conversation,
            )
        )
        if found.first() is None:
            raise WorkbenchError(*RUN_NOT_FOUND)
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            bot_name = (
                await self.ap.persistence_mgr.execute_async(
                    scope_statement(
                        sqlalchemy.select(Bot.name).where(Bot.uuid == task['bot_uuid']), Bot, employee.workspace_uuid
                    )
                )
            ).scalar()
        await self.ap.monitoring_service.record_feedback(
            await self._execution_context(employee),
            feedback_id=f'wb_{run_id}',
            feedback_type=FEEDBACK_TYPES[value],
            bot_id=task['bot_uuid'],
            bot_name=bot_name,
            session_id=conversation,
            message_id=run_id,
            user_id=employee.user_id,
            platform='workbench',
        )
        return {'value': value}

    async def stream(
        self, employee: WorkbenchEmployee, task_uuid: str, after: str | None, run_id: str | None = None
    ) -> WorkbenchStream:
        """Attach to the run a task is answering with: its recorded frames after ``after``, then live.

        ``after`` counts within the run ``run_id`` names. A task with no run in progress, or with
        another run in progress than the one ``run_id`` names, gets a single ``idle`` frame: the
        client reads the history again and attaches to the newer turn it finds there. A run with
        no id yet is told apart by its first frame, which the stream waits for.
        """
        try:
            after_sequence = int(after) if after else None
        except ValueError:
            raise WorkbenchError(400, 'bad_request', 'after must be an integer') from None
        task = await self._owned(employee, task_uuid)
        run = self.runs.current(employee.workspace_uuid, employee.user_id, task['uuid'])
        if run is None or (run_id and run.run_id is not None and run.run_id != run_id):
            return WorkbenchStream.idle()
        # Subscribe before reading the ledger, with no await in between. The orchestrator records
        # each event before passing it on, so every event is in what is read or in what comes live.
        # A run with no id yet has sent no frame, so all of its frames come live.
        frames = run.subscribe()
        events = []
        if run.run_id is not None:
            ledger = RunLedgerStore(self.ap.persistence_mgr.get_db_engine())
            events = await self._run_events(ledger, run.run_id, after_sequence)
        if events:
            # Live frames up to the last event read are already in the replay.
            after_sequence = events[-1]['sequence']
        return WorkbenchStream(run, frames, replay_frames(events), after=after_sequence, follows=run_id or None)

    @staticmethod
    async def _run_events(ledger: RunLedgerStore, run_id: str, after: int | None) -> list[dict]:
        """A run's recorded events after the sequence ``after``, oldest first."""
        events = []
        while True:
            page, after, _, has_more = await ledger.page_run_events(
                run_id=run_id, after_sequence=after, limit=EVENT_PAGE
            )
            events.extend(page)
            if not has_more:
                return events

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
        messages = await self._messages(employee, conversation, [run['event_id'] for run in runs if run['event_id']])
        feedback = await self._feedback(employee, [run['run_id'] for run in runs])
        current = self.runs.current(employee.workspace_uuid, employee.user_id, task['uuid'])
        turns = []
        for run in reversed(runs):
            # An unfinished run that is not the one in progress was cut off by a restart: it ends
            # as failed, as the task list shows it.
            if run.get('status') not in TERMINAL_RUN_STATUSES and (
                current is None or (current.run_id is not None and current.run_id != run['run_id'])
            ):
                run = {**run, 'status': 'failed'}
            events = await self._run_events(ledger, run['run_id'], None)
            said = messages.get(run['event_id'], {'text': '', 'attachments': []})
            turns.append(
                {
                    'event_id': run['event_id'],
                    'text': said['text'],
                    'attachments': said['attachments'],
                    'created_at': datetime.datetime.fromtimestamp(
                        run['created_at_ms'] / 1000, datetime.UTC
                    ).isoformat(),
                    'frames': history_frames(run, events),
                    'feedback': feedback.get(run['run_id']),
                }
            )
        return {'turns': turns, 'next_before': str(next_cursor) if next_cursor is not None else None}

    # -- the admin reading an employee's tasks ---------------------------------

    async def employee_tasks(self, context: TenantContext, user_id: str) -> dict:
        """An employee's tasks, as the employee lists them."""
        return await self.list_tasks(await self._employee(context, user_id))

    async def employee_history(
        self,
        context: TenantContext,
        user_id: str,
        task_uuid: str,
        before: int | None = None,
        limit: int | None = None,
    ) -> dict:
        """One page of an employee's task, as the employee reads it."""
        employee = await self._employee(context, user_id)
        return await self.history(
            employee, task_uuid, None if before is None else str(before), None if limit is None else str(limit)
        )

    async def employee_artifacts(self, context: TenantContext, user_id: str, task_uuid: str) -> dict:
        """The files an employee's task holds, as the employee lists them."""
        return await self.list_artifacts(await self._employee(context, user_id), task_uuid)

    async def employee_artifact_content(
        self, context: TenantContext, user_id: str, task_uuid: str, artifact_id: str
    ) -> dict:
        """One file of an employee's task, as the employee reads it."""
        return await self.artifact_content(await self._employee(context, user_id), task_uuid, artifact_id)

    async def _employee(self, context: TenantContext, user_id: str) -> WorkbenchEmployee:
        """The employee of the admin's Workspace with this ID, or ``employee_not_found``."""
        self.ap.workbench_account_service.require_local()
        row = (
            await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(BizSystemEmployee.user_name).where(BizSystemEmployee.user_id == user_id),
                    BizSystemEmployee,
                    context,
                )
            )
        ).first()
        if row is None:
            raise WorkbenchError(404, 'employee_not_found', 'no employee with this ID')
        return WorkbenchEmployee(require_workspace_uuid(context), user_id, row.user_name)

    async def _messages(self, employee: WorkbenchEmployee, conversation: str, event_ids: list[str]) -> dict[str, dict]:
        """What the employee sent to start each run, by the run's event id."""
        if not event_ids:
            return {}
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                sqlalchemy.select(
                    Transcript.event_id, Transcript.content, Transcript.content_json, Transcript.attachment_refs_json
                ).where(
                    Transcript.conversation_id == conversation,
                    Transcript.workspace_id == employee.workspace_uuid,
                    Transcript.role == 'user',
                    Transcript.event_id.in_(event_ids),
                )
            )
            rows = result.all()
        return {row.event_id: said(row) for row in rows}

    async def _feedback(self, employee: WorkbenchEmployee, run_ids: list[str]) -> dict[str, str]:
        """The employee's like or dislike of each run's reply, by run id, in one query."""
        if not run_ids:
            return {}
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(MonitoringFeedback.feedback_id, MonitoringFeedback.feedback_type).where(
                        MonitoringFeedback.feedback_id.in_([f'wb_{run_id}' for run_id in run_ids])
                    ),
                    MonitoringFeedback,
                    employee.workspace_uuid,
                )
            )
            rows = result.all()
        return {row.feedback_id.removeprefix('wb_'): FEEDBACK_VALUES[row.feedback_type] for row in rows}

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

    async def _update(self, employee: WorkbenchEmployee, task_uuid: str, *conditions, **values) -> int:
        """Update the employee's own task; the number of rows changed."""
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.update(WorkbenchTask)
                    .where(WorkbenchTask.uuid == task_uuid, WorkbenchTask.user_id == employee.user_id, *conditions)
                    .values(**values),
                    WorkbenchTask,
                    employee.workspace_uuid,
                )
            )
        return result.rowcount or 0


__all__ = ['WorkbenchTaskService', 'history_frames']
