"""How the employee workbench was used over a recent window, by employee and by bot, and run by run.

A bot is a digital employee or an employee's personal assistant, told apart by ``kind``.

Runs come from the run ledger, tokens from the monitored LLM calls and ratings from the monitored
feedback. Each counts by conversation, and the Workspace's task table maps a conversation back to
its employee and bot, so the runs of a deleted task are not counted. The number of queries does
not grow with the number of employees or tasks.

The run-by-run list keeps the runs of deleted tasks: deleting a task leaves its runs and messages.
"""

from __future__ import annotations

import datetime
import typing

import sqlalchemy

from ....entity.persistence import bot as persistence_bot
from ....entity.persistence.agent_run import AgentRun
from ....entity.persistence.bizsystem import BizSystemAssistant, BizSystemDepartment, BizSystemEmployee
from ....entity.persistence.monitoring import MonitoringFeedback, MonitoringLLMCall
from ....entity.persistence.transcript import Transcript
from ....entity.persistence.workbench import WorkbenchTask
from .tenant import TenantContext, require_workspace_uuid, scope_statement
from .workbench_run import WorkbenchError, conversation_id, workbench_token_limit
from .workbench_task import FEEDBACK_VALUES, TERMINAL_RUN_STATUSES, run_status, said

if typing.TYPE_CHECKING:
    from .workbench_account import WorkbenchEmployee

WINDOW_DAYS = (7, 30)
# What every workbench conversation id starts with; see ``conversation_id``.
CONVERSATION_PREFIX = 'person_wb_'
# A task uuid is a uuid4 string, so every conversation id of one employee has the same length.
TASK_UUID_LENGTH = 36
# The workbench records its ratings under this platform, as like 1 and dislike 2.
FEEDBACK_PLATFORM = 'workbench'
LIKE = 1
DISLIKE = 2

ACTIVITY_DAYS = (1, 7, 30, 90)
ACTIVITY_STATUSES = ('running', 'completed', 'failed', 'cancelled')
ACTIVITY_DEFAULT_LIMIT = 50
ACTIVITY_MAX_LIMIT = 100
# How much of the text an employee sent the list shows; the task has all of it.
ACTIVITY_TEXT_LENGTH = 300


def _iso(value: datetime.datetime) -> str:
    return value.replace(tzinfo=datetime.UTC).isoformat()


def month_start() -> datetime.datetime:
    """The start of the server's local month as naive UTC, the month the assistants' quota counts in."""
    start = datetime.datetime.now().replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return start.astimezone(datetime.UTC).replace(tzinfo=None)


class WorkbenchUsageService:
    """Workbench usage for the admin: runs, failures, tokens and ratings."""

    def __init__(self, ap: typing.Any):
        self.ap = ap

    async def read_usage(self, context: TenantContext, days: int) -> dict:
        """Usage over the last ``days`` days.

        A run fails as the task list shows it: failed, timed out, or left unfinished while it is
        not the run in progress.
        """
        self.ap.workbench_account_service.require_local()
        if days not in WINDOW_DAYS:
            raise WorkbenchError(400, 'bad_request', 'days must be 7 or 30')
        workspace_uuid = require_workspace_uuid(context)
        since = datetime.datetime.now(datetime.UTC).replace(tzinfo=None) - datetime.timedelta(days=days)
        execute = self.ap.persistence_mgr.execute_async
        Bot = persistence_bot.Bot

        tasks = (
            await execute(
                scope_statement(
                    sqlalchemy.select(
                        WorkbenchTask.uuid,
                        WorkbenchTask.user_id,
                        WorkbenchTask.bot_uuid,
                        BizSystemEmployee.user_name,
                        BizSystemDepartment.name.label('department'),
                        Bot.name.label('bot_name'),
                        sqlalchemy.exists()
                        .where(
                            BizSystemAssistant.workspace_uuid == WorkbenchTask.workspace_uuid,
                            BizSystemAssistant.bot_uuid == WorkbenchTask.bot_uuid,
                        )
                        .label('is_assistant'),
                    )
                    .join(
                        BizSystemEmployee,
                        sqlalchemy.and_(
                            BizSystemEmployee.workspace_uuid == WorkbenchTask.workspace_uuid,
                            BizSystemEmployee.user_id == WorkbenchTask.user_id,
                        ),
                    )
                    .join(
                        Bot,
                        sqlalchemy.and_(
                            Bot.workspace_uuid == WorkbenchTask.workspace_uuid, Bot.uuid == WorkbenchTask.bot_uuid
                        ),
                    )
                    .outerjoin(
                        BizSystemDepartment,
                        sqlalchemy.and_(
                            BizSystemDepartment.id == BizSystemEmployee.department_id,
                            BizSystemDepartment.workspace_uuid == BizSystemEmployee.workspace_uuid,
                        ),
                    ),
                    WorkbenchTask,
                    context,
                )
            )
        ).all()
        by_conversation = {conversation_id(task.user_id, task.uuid): task for task in tasks}
        run_service = self.ap.workbench_task_service.runs
        in_progress = {
            conversation: run
            for conversation, task in by_conversation.items()
            if (run := run_service.current(workspace_uuid, task.user_id, task.uuid)) is not None
        }
        running_ids = [run.run_id for run in in_progress.values() if run.run_id is not None]

        # agent_run has no row-level security: the Workspace condition keeps runs apart.
        unfinished = sqlalchemy.and_(AgentRun.status.not_in(TERMINAL_RUN_STATUSES), AgentRun.run_id.not_in(running_ids))
        run_rows = (
            await execute(
                sqlalchemy.select(
                    AgentRun.conversation_id,
                    sqlalchemy.func.count(AgentRun.id).label('runs'),
                    sqlalchemy.func.sum(
                        sqlalchemy.case((AgentRun.status.in_(('failed', 'timeout')), 1), else_=0)
                    ).label('failed'),
                    sqlalchemy.func.sum(sqlalchemy.case((unfinished, 1), else_=0)).label('cut_off'),
                    sqlalchemy.func.max(AgentRun.created_at).label('last_run_at'),
                )
                .where(
                    AgentRun.workspace_id == workspace_uuid,
                    AgentRun.created_at >= since,
                    AgentRun.conversation_id.startswith(CONVERSATION_PREFIX, autoescape=True),
                )
                .group_by(AgentRun.conversation_id)
            )
        ).all()
        token_rows = (
            await execute(
                scope_statement(
                    sqlalchemy.select(
                        MonitoringLLMCall.session_id,
                        sqlalchemy.func.sum(MonitoringLLMCall.total_tokens).label('tokens'),
                    )
                    .where(
                        MonitoringLLMCall.timestamp >= since,
                        MonitoringLLMCall.session_id.startswith(CONVERSATION_PREFIX, autoescape=True),
                    )
                    .group_by(MonitoringLLMCall.session_id),
                    MonitoringLLMCall,
                    context,
                )
            )
        ).all()
        feedback_rows = (
            await execute(
                scope_statement(
                    sqlalchemy.select(
                        MonitoringFeedback.session_id,
                        MonitoringFeedback.feedback_type,
                        sqlalchemy.func.count(MonitoringFeedback.id).label('count'),
                    )
                    .where(MonitoringFeedback.platform == FEEDBACK_PLATFORM, MonitoringFeedback.timestamp >= since)
                    .group_by(MonitoringFeedback.session_id, MonitoringFeedback.feedback_type),
                    MonitoringFeedback,
                    context,
                )
            )
        ).all()

        employees: dict[str, dict] = {}
        bots: dict[str, dict] = {}
        bot_employees: dict[str, set[str]] = {}

        def rows(task) -> tuple[dict, dict]:
            employee = employees.setdefault(
                task.user_id,
                {
                    'user_id': task.user_id,
                    'user_name': task.user_name,
                    'department': task.department,
                    'tasks': 0,
                    'runs': 0,
                    'failed_runs': 0,
                    'tokens': 0,
                    'likes': 0,
                    'dislikes': 0,
                    'last_active_at': None,
                },
            )
            bot = bots.setdefault(
                task.bot_uuid,
                {
                    'bot_uuid': task.bot_uuid,
                    'name': task.bot_name,
                    'kind': 'assistant' if task.is_assistant else 'digital_employee',
                    'employees': 0,
                    'runs': 0,
                    'failed_runs': 0,
                    'tokens': 0,
                    'likes': 0,
                    'dislikes': 0,
                },
            )
            bot_employees.setdefault(task.bot_uuid, set()).add(task.user_id)
            return employee, bot

        for row in run_rows:
            task = by_conversation.get(row.conversation_id)
            if task is None:
                continue
            run = in_progress.get(row.conversation_id)
            # A run in progress whose id is not known yet may be any unfinished one.
            cut_off = 0 if run is not None and run.run_id is None else int(row.cut_off)
            employee, bot = rows(task)
            employee['tasks'] += 1
            for item in (employee, bot):
                item['runs'] += int(row.runs)
                item['failed_runs'] += int(row.failed) + cut_off
            if employee['last_active_at'] is None or row.last_run_at > employee['last_active_at']:
                employee['last_active_at'] = row.last_run_at
        for row in token_rows:
            task = by_conversation.get(row.session_id)
            if task is None:
                continue
            for item in rows(task):
                item['tokens'] += int(row.tokens or 0)
        for row in feedback_rows:
            task = by_conversation.get(row.session_id)
            if task is None or row.feedback_type not in (LIKE, DISLIKE):
                continue
            for item in rows(task):
                item['likes' if row.feedback_type == LIKE else 'dislikes'] += int(row.count)

        for bot_uuid, bot in bots.items():
            bot['employees'] = len(bot_employees[bot_uuid])
        for employee in employees.values():
            if employee['last_active_at'] is not None:
                employee['last_active_at'] = _iso(employee['last_active_at'])
        employee_list = sorted(employees.values(), key=lambda item: (item['runs'], item['tokens']), reverse=True)
        bot_list = sorted(bots.values(), key=lambda item: (item['runs'], item['tokens']), reverse=True)
        return {
            'since': _iso(since),
            'totals': {
                'employees': len(employee_list),
                'tasks': sum(item['tasks'] for item in employee_list),
                'runs': sum(item['runs'] for item in employee_list),
                'failed_runs': sum(item['failed_runs'] for item in employee_list),
                'tokens': sum(item['tokens'] for item in employee_list),
                'likes': sum(item['likes'] for item in bot_list),
                'dislikes': sum(item['dislikes'] for item in bot_list),
            },
            'employees': employee_list,
            'bots': bot_list,
        }

    async def list_activity(
        self,
        context: TenantContext,
        days: int = 7,
        user_id: str | None = None,
        department_id: int | None = None,
        bot_uuid: str | None = None,
        status: str | None = None,
        before: int | None = None,
        limit: int = ACTIVITY_DEFAULT_LIMIT,
    ) -> dict:
        """The workbench runs of the last ``days`` days, newest first, one page at a time.

        Each item says who sent what to which bot in which task, and how the run went. The status is
        the task list's. ``department_id`` takes the employees in the department now; ``before`` is
        the previous page's ``next_before``. A page takes six queries whatever its filters.
        """
        self.ap.workbench_account_service.require_local()
        if days not in ACTIVITY_DAYS:
            raise WorkbenchError(400, 'bad_request', 'days must be 1, 7, 30 or 90')
        if status is not None and status not in ACTIVITY_STATUSES:
            raise WorkbenchError(400, 'bad_request', 'status must be running, completed, failed or cancelled')
        if not 1 <= limit <= ACTIVITY_MAX_LIMIT:
            raise WorkbenchError(400, 'bad_request', f'limit must be between 1 and {ACTIVITY_MAX_LIMIT}')
        workspace_uuid = require_workspace_uuid(context)
        since = datetime.datetime.now(datetime.UTC).replace(tzinfo=None) - datetime.timedelta(days=days)
        execute = self.ap.persistence_mgr.execute_async
        running = self.ap.workbench_task_service.runs.running_run_ids(workspace_uuid)

        # The employee's ID sits between the prefix and the task uuid; it may hold underscores, so
        # it is cut out by length.
        run_user = sqlalchemy.func.substr(
            AgentRun.conversation_id,
            len(CONVERSATION_PREFIX) + 1,
            sqlalchemy.func.length(AgentRun.conversation_id) - len(CONVERSATION_PREFIX) - TASK_UUID_LENGTH - 1,
        )
        # agent_run has no row-level security: the Workspace condition keeps runs apart.
        query = sqlalchemy.select(
            AgentRun.id,
            AgentRun.run_id,
            AgentRun.event_id,
            AgentRun.conversation_id,
            AgentRun.bot_id,
            AgentRun.status,
            AgentRun.created_at,
            AgentRun.finished_at,
            run_user.label('user_id'),
        ).where(
            AgentRun.workspace_id == workspace_uuid,
            AgentRun.created_at >= since,
            AgentRun.conversation_id.startswith(CONVERSATION_PREFIX, autoescape=True),
        )
        if user_id is not None:
            query = query.where(run_user == user_id)
        if department_id is not None:
            members = scope_statement(
                sqlalchemy.select(BizSystemEmployee.user_id).where(BizSystemEmployee.department_id == department_id),
                BizSystemEmployee,
                context,
            )
            query = query.where(run_user.in_(members))
        if bot_uuid is not None:
            query = query.where(AgentRun.bot_id == bot_uuid)
        if status == 'running':
            query = query.where(AgentRun.run_id.in_(running))
        elif status is not None:
            query = query.where(AgentRun.run_id.not_in(running))
            if status == 'failed':
                query = query.where(AgentRun.status.not_in(('completed', 'cancelled')))
            else:
                query = query.where(AgentRun.status == status)
        if before is not None:
            query = query.where(AgentRun.id < before)
        runs = (await execute(query.order_by(AgentRun.id.desc()).limit(limit + 1))).all()
        more = len(runs) > limit
        runs = runs[:limit]

        user_ids = list({run.user_id for run in runs})
        task_uuids = list({run.conversation_id[-TASK_UUID_LENGTH:] for run in runs})
        bot_uuids = list({run.bot_id for run in runs if run.bot_id})
        event_ids = [run.event_id for run in runs if run.event_id]
        Bot = persistence_bot.Bot
        employees = {
            row.user_id: row
            for row in (
                await execute(
                    scope_statement(
                        sqlalchemy.select(
                            BizSystemEmployee.user_id,
                            BizSystemEmployee.user_name,
                            BizSystemDepartment.name.label('department'),
                        )
                        .outerjoin(
                            BizSystemDepartment,
                            sqlalchemy.and_(
                                BizSystemDepartment.id == BizSystemEmployee.department_id,
                                BizSystemDepartment.workspace_uuid == BizSystemEmployee.workspace_uuid,
                            ),
                        )
                        .where(BizSystemEmployee.user_id.in_(user_ids)),
                        BizSystemEmployee,
                        context,
                    )
                )
            ).all()
        }
        tasks = {
            (row.user_id, row.uuid): row.title
            for row in (
                await execute(
                    scope_statement(
                        sqlalchemy.select(WorkbenchTask.uuid, WorkbenchTask.user_id, WorkbenchTask.title).where(
                            WorkbenchTask.uuid.in_(task_uuids)
                        ),
                        WorkbenchTask,
                        context,
                    )
                )
            ).all()
        }
        bot_names = {
            row.uuid: row.name
            for row in (
                await execute(
                    scope_statement(sqlalchemy.select(Bot.uuid, Bot.name).where(Bot.uuid.in_(bot_uuids)), Bot, context)
                )
            ).all()
        }
        sent = {
            row.event_id: said(row)
            for row in (
                await execute(
                    sqlalchemy.select(
                        Transcript.event_id,
                        Transcript.content,
                        Transcript.content_json,
                        Transcript.attachment_refs_json,
                    ).where(
                        Transcript.workspace_id == workspace_uuid,
                        Transcript.role == 'user',
                        Transcript.event_id.in_(event_ids),
                    )
                )
            ).all()
        }
        feedback = {
            row.feedback_id.removeprefix('wb_'): FEEDBACK_VALUES.get(row.feedback_type)
            for row in (
                await execute(
                    scope_statement(
                        sqlalchemy.select(MonitoringFeedback.feedback_id, MonitoringFeedback.feedback_type).where(
                            MonitoringFeedback.feedback_id.in_([f'wb_{run.run_id}' for run in runs])
                        ),
                        MonitoringFeedback,
                        context,
                    )
                )
            ).all()
        }

        items = []
        for run in runs:
            task_uuid = run.conversation_id[-TASK_UUID_LENGTH:]
            employee = employees.get(run.user_id)
            title = tasks.get((run.user_id, task_uuid))
            message = sent.get(run.event_id) or {'text': '', 'attachments': []}
            text = message['text']
            if len(text) > ACTIVITY_TEXT_LENGTH:
                text = text[:ACTIVITY_TEXT_LENGTH] + '…'
            items.append(
                {
                    'run_id': run.run_id,
                    'created_at': _iso(run.created_at),
                    'finished_at': _iso(run.finished_at) if run.finished_at else None,
                    'status': run_status(run.status, run.run_id in running),
                    'user_id': run.user_id,
                    'user_name': employee.user_name if employee else None,
                    'department': employee.department if employee else None,
                    'bot_uuid': run.bot_id,
                    'bot_name': bot_names.get(run.bot_id),
                    'task': None if title is None else {'uuid': task_uuid, 'title': title},
                    'text': text,
                    'attachments': [attachment['name'] for attachment in message['attachments']],
                    'feedback': feedback.get(run.run_id),
                }
            )
        return {'items': items, 'next_before': runs[-1].id if more else None}

    async def used_tokens(self, employee: WorkbenchEmployee, bot_uuid: str) -> int:
        """Tokens the employee's workbench tasks used on the bot this month, deleted tasks included.

        The length test keeps out employees whose ID starts with this one's followed by ``_``.
        """
        prefix = conversation_id(employee.user_id, '')
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            result = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(sqlalchemy.func.sum(MonitoringLLMCall.total_tokens)).where(
                        MonitoringLLMCall.bot_id == bot_uuid,
                        MonitoringLLMCall.session_id.startswith(prefix, autoescape=True),
                        sqlalchemy.func.length(MonitoringLLMCall.session_id) == len(prefix) + TASK_UUID_LENGTH,
                        MonitoringLLMCall.timestamp >= month_start(),
                    ),
                    MonitoringLLMCall,
                    employee.workspace_uuid,
                )
            )
        return int(result.scalar() or 0)

    async def month_tokens(self, employee: WorkbenchEmployee, bot_uuid: str) -> dict:
        """The employee's tokens on the bot this month and the bot's monthly limit, 0 for none."""
        Bot = persistence_bot.Bot
        async with self.ap.persistence_mgr.tenant_scope(employee.workspace_uuid):
            config = (
                await self.ap.persistence_mgr.execute_async(
                    scope_statement(
                        sqlalchemy.select(Bot.adapter_config).where(Bot.uuid == bot_uuid), Bot, employee.workspace_uuid
                    )
                )
            ).scalar()
        # A bot deleted since the caller checked it has no limit left to show.
        return {'used': await self.used_tokens(employee, bot_uuid), 'limit': workbench_token_limit(config or {})}


__all__ = ['WorkbenchUsageService']
