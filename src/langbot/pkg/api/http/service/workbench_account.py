"""Accounts business system employees sign in to the employee workbench with.

An employee account is a LangBot account that belongs to no Workspace. The employee record of
the local Workspace points at it, and every workbench request finds the employee through that
link again, so removing the link or disabling the account takes effect on the next request.
"""

from __future__ import annotations

import dataclasses
import datetime
import re
import secrets
import time
import typing
import unicodedata
import uuid

import argon2
import sqlalchemy

from ....entity.persistence import bot as persistence_bot
from ....entity.persistence import user as persistence_user
from ....entity.persistence.bizsystem import (
    BizSystemAssistant,
    BizSystemDepartment,
    BizSystemEmployee,
    BizSystemEmployeeRole,
    BizSystemRole,
    BizSystemRoleBot,
)
from ....persistence.dialect import is_unique_violation, upsert_insert
from ....platform.adapters.bizsystem.types import ADAPTER_NAME
from ....utils import bounded_executor
from ....workspace.collaboration import normalize_email
from .bizsystem_assistant import (
    admits_everyone,
    assistant_enabled,
    department_sizes,
    employee_assignments,
    role_sizes,
)
from .tenant import TenantContext, require_workspace_uuid, scope_statement
from .totp import TotpRequiredError
from .workbench_run import WorkbenchError

if typing.TYPE_CHECKING:
    from ....core.app import Application

# Failed logins per employee ID within one window; then every login is refused until it ends.
MAX_FAILURES = 5
FAILURE_WINDOW_SECONDS = 15 * 60
MIN_PASSWORD_LENGTH = 8
MAX_PASSWORD_LENGTH = 128
MAX_TEXT_LENGTH = 255
# Of a department or a role.
MAX_NAME_LENGTH = 100
ACCOUNT_EMAIL_DOMAIN = 'employee.invalid'
# Starter prompts a digital employee shows, and the length of each.
MAX_STARTER_PROMPTS = 4
MAX_STARTER_PROMPT_LENGTH = 200
# The preset portraits the workbench draws for a digital employee.
AVATAR_PRESETS = frozenset({'ops', 'qa', 'rd', 'supply', 'finance', 'admin', 'maint', 'support'})
# The key POST /api/v1/files/images returns for an uploaded image: StorageMgr.scoped_object_key
# with the owner type upload_image, ending in one of the image extensions that route accepts.
AVATAR_IMAGE_KEY = re.compile(
    r'v1/[a-f0-9]{24}/[0-9a-fA-F-]{36}/[1-9][0-9]*/upload_image/[a-f0-9]{32}/[a-f0-9]{64}'
    r'\.(?i:png|jpe?g|gif|webp)'
)
# The account statuses an admin may set.
ACCOUNT_STATUSES = (persistence_user.AccountStatus.ACTIVE.value, persistence_user.AccountStatus.DISABLED.value)


@dataclasses.dataclass(frozen=True)
class WorkbenchEmployee:
    workspace_uuid: str
    user_id: str
    user_name: str


def _text(value: typing.Any, field: str) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > MAX_TEXT_LENGTH:
        raise WorkbenchError(400, 'bad_request', f'{field} must be 1 to {MAX_TEXT_LENGTH} characters')
    return value


def _name(value: typing.Any) -> str:
    """The name of a department or a role, trimmed."""
    if not isinstance(value, str) or not 1 <= len(value.strip()) <= MAX_NAME_LENGTH:
        raise WorkbenchError(400, 'bad_request', f'name must be 1 to {MAX_NAME_LENGTH} characters')
    name = value.strip()
    # Line breaks, control and zero-width characters would make two names look the same. Spaces
    # of any width stay: names pasted from a spreadsheet may hold them.
    if any(unicodedata.category(char)[0] == 'C' or unicodedata.category(char) in ('Zl', 'Zp') for char in name):
        raise WorkbenchError(400, 'bad_request', 'name must not contain control or invisible characters')
    return name


def _department_conflict(exc: sqlalchemy.exc.IntegrityError) -> Exception:
    """The 409 for a department name already taken, or the error itself for any other failure."""
    if is_unique_violation(exc, constraints=('uq_bizsystem_department',), columns=('workspace_uuid', 'name')):
        return WorkbenchError(409, 'department_exists', 'a department with this name exists')
    return exc


def _role_conflict(exc: sqlalchemy.exc.IntegrityError) -> Exception:
    """The 409 for a role name already taken, or the error itself for any other failure."""
    if is_unique_violation(exc, constraints=('uq_bizsystem_role',), columns=('workspace_uuid', 'name')):
        return WorkbenchError(409, 'role_exists', 'a role with this name exists')
    return exc


def _role_not_found() -> WorkbenchError:
    return WorkbenchError(404, 'role_not_found', 'no role with this ID')


def _invalid_bot() -> WorkbenchError:
    return WorkbenchError(400, 'invalid_bot', 'every bot must be a Business System bot of this Workspace')


def is_employee_account(normalized_email: str) -> bool:
    """Whether an account is one the workbench created for an employee."""
    return normalized_email.endswith(f'@{ACCOUNT_EMAIL_DOMAIN}')


def generated_password() -> str:
    """A random password for a new or reset account.

    It never starts with '-': a spreadsheet the admin pastes the passwords into reads that as a formula.
    """
    while (password := secrets.token_urlsafe(12)).startswith('-'):
        pass
    return password


def password_problem(password: str) -> str | None:
    """Why a password chosen for an employee account is refused, or None when it is accepted."""
    if not MIN_PASSWORD_LENGTH <= len(password) <= MAX_PASSWORD_LENGTH:
        return f'password must be {MIN_PASSWORD_LENGTH} to {MAX_PASSWORD_LENGTH} characters'
    return None


class WorkbenchAccountService:
    ap: Application

    def __init__(self, ap: Application) -> None:
        self.ap = ap
        # employee ID -> (monotonic start of the failure window, failures in it). Process-local:
        # only one Core process serves the workbench.
        self._failures: dict[str, tuple[float, int]] = {}
        self._pruned_at = time.monotonic()

    def require_local(self) -> None:
        deployment_mode = getattr(getattr(self.ap, 'deployment', None), 'mode', 'oss')
        if deployment_mode == 'cloud' or self.ap.workspace_service.policy.multi_workspace_enabled:
            raise WorkbenchError(400, 'not_supported', 'employee accounts are available in local mode only')

    async def _local_workspace_uuid(self) -> str:
        return (await self.ap.workspace_service.get_local_execution_binding()).workspace_uuid

    # -- accounts --------------------------------------------------------------

    async def create_account(
        self,
        context: TenantContext,
        user_id: str,
        user_name: str | None = None,
        password: str | None = None,
    ) -> dict:
        """Create the account an employee signs in with, and the employee record if it is missing.

        The generated password is returned once and never stored in clear text.
        """
        self.require_local()
        workspace_uuid = require_workspace_uuid(context)
        _text(user_id, 'user_id')
        if user_name is not None:
            user_name = _text(user_name, 'user_name').strip()
        generated = password is None
        if generated:
            password = generated_password()
        elif problem := password_problem(password):
            raise WorkbenchError(400, 'bad_request', problem)

        user_service = self.ap.user_service
        hashed_password = await user_service._hash_password(password)
        email = normalize_email(f'{uuid.uuid4()}@{ACCOUNT_EMAIL_DOMAIN}')
        persistence = self.ap.persistence_mgr
        employee = (BizSystemEmployee.workspace_uuid == workspace_uuid, BizSystemEmployee.user_id == user_id)
        async with persistence.tenant_write_uow(workspace_uuid, operation='workbench.accounts.create') as uow:
            existing = (
                await persistence.execute_async(sqlalchemy.select(BizSystemEmployee.account_uuid).where(*employee))
            ).first()
            if existing is None:
                if user_name is None:
                    raise WorkbenchError(400, 'bad_request', 'user_name is required for a new employee')
                await persistence.execute_async(
                    upsert_insert(persistence, BizSystemEmployee)
                    .values(workspace_uuid=workspace_uuid, user_id=user_id, user_name=user_name)
                    .on_conflict_do_nothing(
                        index_elements=[BizSystemEmployee.workspace_uuid, BizSystemEmployee.user_id]
                    )
                )
            elif existing.account_uuid is not None:
                raise WorkbenchError(409, 'account_exists', 'the employee already has an account')

            account = user_service._new_account(email, hashed_password)
            uow.session.add(account)
            await uow.flush()
            # Conditional, so a concurrent request that linked another account first wins and this
            # one rolls back together with the account it inserted.
            linked_name = (
                await persistence.execute_async(
                    sqlalchemy.update(BizSystemEmployee)
                    .where(*employee, BizSystemEmployee.account_uuid.is_(None))
                    .values(account_uuid=account.uuid)
                    .returning(BizSystemEmployee.user_name)
                )
            ).scalar_one_or_none()
            if linked_name is None:
                raise WorkbenchError(409, 'account_exists', 'the employee already has an account')

        result = {'user_id': user_id, 'user_name': linked_name}
        if generated:
            result['password'] = password
        return result

    async def list_employees(self, context: TenantContext) -> dict:
        """Every employee of the Workspace, most recently active first, with their account, roles and bots.

        The bots are those the employee's roles grant. A bot that admits every signed-in employee
        needs no grant, so it is not listed.
        """
        self.require_local()
        execute = self.ap.persistence_mgr.execute_async
        Bot = persistence_bot.Bot
        User = persistence_user.User
        employees = (
            await execute(
                scope_statement(
                    sqlalchemy.select(
                        BizSystemEmployee.user_id,
                        BizSystemEmployee.user_name,
                        BizSystemEmployee.last_seen_at,
                        BizSystemEmployee.account_uuid,
                        User.status,
                        BizSystemDepartment.id.label('department_id'),
                        BizSystemDepartment.name.label('department_name'),
                    )
                    .outerjoin(User, User.uuid == BizSystemEmployee.account_uuid)
                    .outerjoin(
                        BizSystemDepartment,
                        sqlalchemy.and_(
                            BizSystemDepartment.id == BizSystemEmployee.department_id,
                            BizSystemDepartment.workspace_uuid == BizSystemEmployee.workspace_uuid,
                        ),
                    )
                    .order_by(BizSystemEmployee.last_seen_at.desc()),
                    BizSystemEmployee,
                    context,
                )
            )
        ).all()
        assigned = employee_assignments(require_workspace_uuid(context)).subquery()
        assignments = (
            await execute(
                scope_statement(
                    sqlalchemy.select(assigned.c.user_id, Bot.uuid, Bot.name, Bot.adapter_config)
                    .join(Bot, Bot.uuid == assigned.c.bot_uuid)
                    .order_by(Bot.name),
                    Bot,
                    context,
                )
            )
        ).all()
        bots: dict[str, list[dict]] = {}
        for row in assignments:
            if not admits_everyone(row.adapter_config):
                bots.setdefault(row.user_id, []).append({'uuid': row.uuid, 'name': row.name})
        roles: dict[str, list[dict]] = {}
        for row in await self._held_roles(context):
            roles.setdefault(row.user_id, []).append({'id': row.id, 'name': row.name})
        return {
            'employees': [
                {
                    'user_id': row.user_id,
                    'user_name': row.user_name,
                    'last_seen_at': row.last_seen_at.replace(tzinfo=datetime.UTC).isoformat(),
                    'account': None if row.account_uuid is None else {'status': row.status},
                    'department': None
                    if row.department_id is None
                    else {'id': row.department_id, 'name': row.department_name},
                    'roles': roles.get(row.user_id, []),
                    'bots': bots.get(row.user_id, []),
                }
                for row in employees
            ]
        }

    async def reset_password(self, context: TenantContext, user_id: str, password: str | None = None) -> dict:
        """Set a new password on an employee's account; a generated one is returned once.

        Sessions already signed in stay valid, as with the upstream password reset.
        """
        self.require_local()
        generated = password is None
        if generated:
            password = generated_password()
        elif problem := password_problem(password):
            raise WorkbenchError(400, 'bad_request', problem)
        account_uuid = await self._account_uuid(context, user_id)
        hashed_password = await self.ap.user_service._hash_password(password)
        await self.ap.persistence_mgr.execute_async(
            sqlalchemy.update(persistence_user.User)
            .where(persistence_user.User.uuid == account_uuid)
            .values(password=hashed_password)
        )
        return {'password': password} if generated else {}

    async def set_account_status(self, context: TenantContext, user_id: str, status: str) -> dict:
        """Disable or enable an employee's account; sign-in checks the status on every request."""
        self.require_local()
        if status not in ACCOUNT_STATUSES:
            raise WorkbenchError(400, 'bad_request', 'status must be active or disabled')
        account_uuid = await self._account_uuid(context, user_id)
        await self.ap.persistence_mgr.execute_async(
            sqlalchemy.update(persistence_user.User)
            .where(persistence_user.User.uuid == account_uuid)
            .values(status=status)
        )
        return {'status': status}

    # -- departments -----------------------------------------------------------

    async def list_departments(self, context: TenantContext) -> dict:
        """Every department by name, with its employee count."""
        self.require_local()
        execute = self.ap.persistence_mgr.execute_async
        departments = (
            await execute(
                scope_statement(
                    sqlalchemy.select(BizSystemDepartment.id, BizSystemDepartment.name).order_by(
                        BizSystemDepartment.name
                    ),
                    BizSystemDepartment,
                    context,
                )
            )
        ).all()
        counts = dict((await execute(department_sizes(require_workspace_uuid(context)))).all())
        return {
            'departments': [
                {'id': row.id, 'name': row.name, 'employee_count': int(counts.get(row.id, 0))} for row in departments
            ]
        }

    async def create_department(self, context: TenantContext, name: str) -> dict:
        self.require_local()
        name = _name(name)
        try:
            department_id = (
                await self.ap.persistence_mgr.execute_async(
                    sqlalchemy.insert(BizSystemDepartment)
                    .values(workspace_uuid=require_workspace_uuid(context), name=name)
                    .returning(BizSystemDepartment.id)
                )
            ).scalar_one()
        except sqlalchemy.exc.IntegrityError as exc:
            raise _department_conflict(exc) from exc
        return {'id': department_id, 'name': name, 'employee_count': 0}

    async def rename_department(self, context: TenantContext, department_id: int, name: str) -> dict:
        self.require_local()
        name = _name(name)
        try:
            renamed = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.update(BizSystemDepartment)
                    .where(BizSystemDepartment.id == department_id)
                    .values(name=name),
                    BizSystemDepartment,
                    context,
                )
            )
        except sqlalchemy.exc.IntegrityError as exc:
            raise _department_conflict(exc) from exc
        if renamed.rowcount == 0:
            raise WorkbenchError(404, 'department_not_found', 'no department with this ID')
        listed = (await self.list_departments(context))['departments']
        department = next((department for department in listed if department['id'] == department_id), None)
        if department is None:
            # Deleted since it was renamed.
            raise WorkbenchError(404, 'department_not_found', 'no department with this ID')
        return department

    async def delete_department(self, context: TenantContext, department_id: int) -> dict:
        """Delete a department: its employees are left without one and keep their roles."""
        self.require_local()
        deleted = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.delete(BizSystemDepartment).where(BizSystemDepartment.id == department_id),
                BizSystemDepartment,
                context,
            )
        )
        if deleted.rowcount == 0:
            raise WorkbenchError(404, 'department_not_found', 'no department with this ID')
        return {}

    async def set_employee_department(self, context: TenantContext, user_id: str, department_id: int | None) -> dict:
        """Put an employee in a department, or in none."""
        self.require_local()
        execute = self.ap.persistence_mgr.execute_async
        department = None
        if department_id is not None:
            row = (
                await execute(
                    scope_statement(
                        sqlalchemy.select(BizSystemDepartment.id, BizSystemDepartment.name).where(
                            BizSystemDepartment.id == department_id
                        ),
                        BizSystemDepartment,
                        context,
                    )
                )
            ).first()
            if row is None:
                raise WorkbenchError(404, 'department_not_found', 'no department with this ID')
            department = {'id': row.id, 'name': row.name}
        try:
            updated = await execute(
                scope_statement(
                    sqlalchemy.update(BizSystemEmployee)
                    .where(BizSystemEmployee.user_id == user_id)
                    .values(department_id=department_id),
                    BizSystemEmployee,
                    context,
                )
            )
        except sqlalchemy.exc.IntegrityError as exc:
            # The department's only key here: it was deleted after the check above.
            raise WorkbenchError(404, 'department_not_found', 'no department with this ID') from exc
        if updated.rowcount == 0:
            raise WorkbenchError(404, 'employee_not_found', 'no employee with this ID')
        return {'department': department}

    # -- roles -----------------------------------------------------------------
    # A bot whose ``employee_access`` is ``assigned`` answers the employees holding a role that
    # grants it. Roles decide nothing else.

    async def list_roles(self, context: TenantContext) -> dict:
        """Every role by name, with the bots it grants and its number of holders."""
        self.require_local()
        return {'roles': await self._roles(context)}

    async def create_role(self, context: TenantContext, name: str) -> dict:
        self.require_local()
        name = _name(name)
        try:
            role_id = (
                await self.ap.persistence_mgr.execute_async(
                    sqlalchemy.insert(BizSystemRole)
                    .values(workspace_uuid=require_workspace_uuid(context), name=name)
                    .returning(BizSystemRole.id)
                )
            ).scalar_one()
        except sqlalchemy.exc.IntegrityError as exc:
            raise _role_conflict(exc) from exc
        return {'role': {'id': role_id, 'name': name, 'bots': [], 'members': 0}}

    async def rename_role(self, context: TenantContext, role_id: int, name: str) -> dict:
        self.require_local()
        name = _name(name)
        try:
            renamed = await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.update(BizSystemRole).where(BizSystemRole.id == role_id).values(name=name),
                    BizSystemRole,
                    context,
                )
            )
        except sqlalchemy.exc.IntegrityError as exc:
            raise _role_conflict(exc) from exc
        if renamed.rowcount == 0:
            raise _role_not_found()
        return {'role': await self._role(context, role_id)}

    async def delete_role(self, context: TenantContext, role_id: int) -> dict:
        """Delete a role: its holders lose the bots no other role of theirs grants."""
        self.require_local()
        deleted = await self.ap.persistence_mgr.execute_async(
            scope_statement(sqlalchemy.delete(BizSystemRole).where(BizSystemRole.id == role_id), BizSystemRole, context)
        )
        if deleted.rowcount == 0:
            raise _role_not_found()
        return {}

    async def set_role_bots(self, context: TenantContext, role_id: int, bot_uuids: list[str]) -> dict:
        """Make ``bot_uuids`` the Business System bots the role grants."""
        self.require_local()
        persistence = self.ap.persistence_mgr
        workspace_uuid = require_workspace_uuid(context)
        wanted = set(bot_uuids)
        await self._require_role(context, role_id)
        Bot = persistence_bot.Bot
        found = set(
            (
                await persistence.execute_async(
                    scope_statement(
                        sqlalchemy.select(Bot.uuid).where(Bot.uuid.in_(wanted), Bot.adapter == ADAPTER_NAME),
                        Bot,
                        context,
                    )
                )
            ).scalars()
        )
        if wanted - found:
            raise _invalid_bot()
        try:
            async with persistence.tenant_write_uow(workspace_uuid, operation='workbench.roles.set_bots'):
                await persistence.execute_async(
                    sqlalchemy.delete(BizSystemRoleBot).where(
                        BizSystemRoleBot.workspace_uuid == workspace_uuid,
                        BizSystemRoleBot.role_id == role_id,
                        BizSystemRoleBot.bot_uuid.not_in(wanted),
                    )
                )
                if wanted:
                    await persistence.execute_async(
                        upsert_insert(persistence, BizSystemRoleBot)
                        .values(
                            [
                                {'workspace_uuid': workspace_uuid, 'role_id': role_id, 'bot_uuid': bot_uuid}
                                for bot_uuid in sorted(wanted)
                            ]
                        )
                        .on_conflict_do_nothing(
                            index_elements=[
                                BizSystemRoleBot.workspace_uuid,
                                BizSystemRoleBot.role_id,
                                BizSystemRoleBot.bot_uuid,
                            ]
                        )
                    )
        except sqlalchemy.exc.IntegrityError as exc:
            # A key failed: the role or a bot was deleted after the checks above.
            await self._require_role(context, role_id)
            raise _invalid_bot() from exc
        return {'role': await self._role(context, role_id)}

    async def set_employee_roles(self, context: TenantContext, user_id: str, role_ids: list[int]) -> dict:
        """Make ``role_ids`` the roles an employee holds."""
        self.require_local()
        persistence = self.ap.persistence_mgr
        workspace_uuid = require_workspace_uuid(context)
        wanted = set(role_ids)
        await self._require_employee(context, user_id)
        found = set(
            (
                await persistence.execute_async(
                    scope_statement(
                        sqlalchemy.select(BizSystemRole.id).where(BizSystemRole.id.in_(wanted)), BizSystemRole, context
                    )
                )
            ).scalars()
        )
        if wanted - found:
            raise _role_not_found()
        try:
            async with persistence.tenant_write_uow(workspace_uuid, operation='workbench.employees.set_roles'):
                await persistence.execute_async(
                    sqlalchemy.delete(BizSystemEmployeeRole).where(
                        BizSystemEmployeeRole.workspace_uuid == workspace_uuid,
                        BizSystemEmployeeRole.user_id == user_id,
                        BizSystemEmployeeRole.role_id.not_in(wanted),
                    )
                )
                if wanted:
                    await persistence.execute_async(
                        upsert_insert(persistence, BizSystemEmployeeRole)
                        .values(
                            [
                                {'workspace_uuid': workspace_uuid, 'user_id': user_id, 'role_id': role_id}
                                for role_id in sorted(wanted)
                            ]
                        )
                        .on_conflict_do_nothing(
                            index_elements=[
                                BizSystemEmployeeRole.workspace_uuid,
                                BizSystemEmployeeRole.user_id,
                                BizSystemEmployeeRole.role_id,
                            ]
                        )
                    )
        except sqlalchemy.exc.IntegrityError as exc:
            # A key failed: the employee or a role was deleted after the checks above.
            await self._require_employee(context, user_id)
            raise _role_not_found() from exc
        return {'roles': [{'id': row.id, 'name': row.name} for row in await self._held_roles(context, user_id)]}

    async def _roles(self, context: TenantContext, role_id: int | None = None) -> list[dict]:
        """The roles by name, or the one with ``role_id``, with the bots each grants and its holders.

        A granted bot moved to another adapter is left out, so the next ``set_role_bots`` drops it.
        """
        execute = self.ap.persistence_mgr.execute_async
        Bot = persistence_bot.Bot
        roles = sqlalchemy.select(BizSystemRole.id, BizSystemRole.name).order_by(BizSystemRole.name)
        grants = (
            sqlalchemy.select(BizSystemRoleBot.role_id, Bot.uuid, Bot.name)
            .join(
                Bot,
                sqlalchemy.and_(
                    Bot.workspace_uuid == BizSystemRoleBot.workspace_uuid, Bot.uuid == BizSystemRoleBot.bot_uuid
                ),
            )
            .where(Bot.adapter == ADAPTER_NAME)
            .order_by(Bot.name)
        )
        if role_id is not None:
            roles = roles.where(BizSystemRole.id == role_id)
            grants = grants.where(BizSystemRoleBot.role_id == role_id)
        rows = (await execute(scope_statement(roles, BizSystemRole, context))).all()
        bots: dict[int, list[dict]] = {}
        for row in (await execute(scope_statement(grants, BizSystemRoleBot, context))).all():
            bots.setdefault(row.role_id, []).append({'uuid': row.uuid, 'name': row.name})
        sizes = dict((await execute(role_sizes(require_workspace_uuid(context)))).all())
        return [
            {'id': row.id, 'name': row.name, 'bots': bots.get(row.id, []), 'members': int(sizes.get(row.id, 0))}
            for row in rows
        ]

    async def _role(self, context: TenantContext, role_id: int) -> dict:
        roles = await self._roles(context, role_id)
        if not roles:
            # Deleted meanwhile.
            raise _role_not_found()
        return roles[0]

    async def _require_role(self, context: TenantContext, role_id: int) -> None:
        found = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(BizSystemRole.id).where(BizSystemRole.id == role_id), BizSystemRole, context
            )
        )
        if found.first() is None:
            raise _role_not_found()

    async def _require_employee(self, context: TenantContext, user_id: str) -> None:
        found = await self.ap.persistence_mgr.execute_async(
            scope_statement(
                sqlalchemy.select(BizSystemEmployee.id).where(BizSystemEmployee.user_id == user_id),
                BizSystemEmployee,
                context,
            )
        )
        if found.first() is None:
            raise WorkbenchError(404, 'employee_not_found', 'no employee with this ID')

    async def _held_roles(self, context: TenantContext, user_id: str | None = None) -> list:
        """``(user_id, id, name)`` of the roles employees hold, by role name; of one employee or all."""
        statement = (
            sqlalchemy.select(BizSystemEmployeeRole.user_id, BizSystemRole.id, BizSystemRole.name)
            .join(
                BizSystemRole,
                sqlalchemy.and_(
                    BizSystemRole.workspace_uuid == BizSystemEmployeeRole.workspace_uuid,
                    BizSystemRole.id == BizSystemEmployeeRole.role_id,
                ),
            )
            .order_by(BizSystemRole.name)
        )
        if user_id is not None:
            statement = statement.where(BizSystemEmployeeRole.user_id == user_id)
        return (
            await self.ap.persistence_mgr.execute_async(scope_statement(statement, BizSystemEmployeeRole, context))
        ).all()

    async def _account_uuid(self, context: TenantContext, user_id: str) -> str:
        """The account of an employee, or the 404 that says which of the two is missing."""
        row = (
            await self.ap.persistence_mgr.execute_async(
                scope_statement(
                    sqlalchemy.select(BizSystemEmployee.account_uuid).where(BizSystemEmployee.user_id == user_id),
                    BizSystemEmployee,
                    context,
                )
            )
        ).first()
        if row is None:
            raise WorkbenchError(404, 'employee_not_found', 'no employee with this ID')
        if row.account_uuid is None:
            raise WorkbenchError(404, 'account_not_found', 'the employee has no account')
        return row.account_uuid

    # -- login -----------------------------------------------------------------

    def _check_attempts(self, user_id: str, now: float) -> None:
        if now - self._pruned_at >= FAILURE_WINDOW_SECONDS:
            self._failures = {
                key: entry for key, entry in self._failures.items() if now - entry[0] < FAILURE_WINDOW_SECONDS
            }
            self._pruned_at = now
        entry = self._failures.get(user_id)
        if entry is None:
            return
        if now - entry[0] >= FAILURE_WINDOW_SECONDS:
            del self._failures[user_id]
        elif entry[1] >= MAX_FAILURES:
            raise WorkbenchError(429, 'too_many_attempts', 'too many failed logins, try again later')

    def _failed_login(self, user_id: str, now: float) -> WorkbenchError:
        started_at, failures = self._failures.get(user_id, (now, 0))
        self._failures[user_id] = (started_at, failures + 1)
        return WorkbenchError(401, 'invalid_credentials', 'the employee ID or password is incorrect')

    async def login(self, payload: typing.Any) -> dict:
        """Sign an employee in with their employee ID and password; returns the account JWT."""
        self.require_local()
        if not isinstance(payload, dict):
            raise WorkbenchError(400, 'bad_request', 'body must be a JSON object')
        user_id = payload.get('user_id')
        password = payload.get('password')
        if not isinstance(user_id, str) or not user_id or not isinstance(password, str) or not password:
            raise WorkbenchError(400, 'bad_request', 'user_id and password are required')

        now = time.monotonic()
        self._check_attempts(user_id, now)
        workspace_uuid = await self._local_workspace_uuid()
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            employee = (
                await self.ap.persistence_mgr.execute_async(
                    scope_statement(
                        sqlalchemy.select(BizSystemEmployee.user_name, BizSystemEmployee.account_uuid).where(
                            BizSystemEmployee.user_id == user_id
                        ),
                        BizSystemEmployee,
                        workspace_uuid,
                    )
                )
            ).first()
        if employee is None or employee.account_uuid is None:
            raise self._failed_login(user_id, now)
        account = await self.ap.user_service.get_user_by_uuid(employee.account_uuid)
        if account is None:
            raise self._failed_login(user_id, now)

        try:
            token = await self.ap.user_service.authenticate(account.user, password, None)
        except TotpRequiredError:
            raise WorkbenchError(
                403, 'second_factor_unsupported', 'the workbench does not support a second sign-in factor'
            ) from None
        except bounded_executor.BlockingWorkCapacityError:
            raise WorkbenchError(503, 'busy', 'sign-in is busy, try again shortly') from None
        except (argon2.exceptions.VerifyMismatchError, ValueError):
            # Unknown account, no password, disabled account or wrong password.
            raise self._failed_login(user_id, now) from None
        return {'token': token, 'employee': {'user_id': user_id, 'user_name': employee.user_name}}

    # -- the signed-in employee ------------------------------------------------

    async def current_employee(self, account) -> WorkbenchEmployee:
        """The employee of the local Workspace whose account is ``account``."""
        self.require_local()
        workspace_uuid = await self._local_workspace_uuid()
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            row = (
                await self.ap.persistence_mgr.execute_async(
                    scope_statement(
                        sqlalchemy.select(BizSystemEmployee.user_id, BizSystemEmployee.user_name).where(
                            BizSystemEmployee.account_uuid == account.uuid
                        ),
                        BizSystemEmployee,
                        workspace_uuid,
                    )
                )
            ).first()
        if row is None:
            raise WorkbenchError(403, 'not_employee', 'the account is not an employee')
        return WorkbenchEmployee(workspace_uuid=workspace_uuid, user_id=row.user_id, user_name=row.user_name)

    async def usable_bots(self, employee: WorkbenchEmployee) -> list[dict]:
        """Digital employees the employee may use, then their own personal assistants; each by name."""
        workspace_uuid = employee.workspace_uuid
        execute = self.ap.persistence_mgr.execute_async
        Bot = persistence_bot.Bot
        async with self.ap.persistence_mgr.tenant_scope(workspace_uuid):
            bots = (
                await execute(
                    scope_statement(
                        sqlalchemy.select(Bot.uuid, Bot.name, Bot.description, Bot.adapter_config).where(
                            Bot.adapter == ADAPTER_NAME, Bot.enable.is_(True)
                        ),
                        Bot,
                        workspace_uuid,
                    )
                )
            ).all()
            assigned = {
                row.bot_uuid for row in await execute(employee_assignments(workspace_uuid, user_id=employee.user_id))
            }
            assistants = (
                await execute(
                    scope_statement(
                        sqlalchemy.select(BizSystemAssistant.host_bot_uuid, Bot.uuid, Bot.name, Bot.description)
                        .join(
                            Bot,
                            sqlalchemy.and_(
                                Bot.workspace_uuid == BizSystemAssistant.workspace_uuid,
                                Bot.uuid == BizSystemAssistant.bot_uuid,
                            ),
                        )
                        .where(BizSystemAssistant.user_id == employee.user_id),
                        BizSystemAssistant,
                        workspace_uuid,
                    )
                )
            ).all()

        # Enabled Business System bots that answer this employee; they also host the assistants.
        admitted = {bot.uuid: bot for bot in bots if admits_everyone(bot.adapter_config) or bot.uuid in assigned}
        digital_employees = sorted(admitted.values(), key=lambda bot: bot.name)
        own_assistants = sorted(
            (
                row
                for row in assistants
                if row.host_bot_uuid in admitted and assistant_enabled(admitted[row.host_bot_uuid].adapter_config)
            ),
            key=lambda row: row.name,
        )
        return [
            {
                **_bot_item(bot, 'digital_employee'),
                'category': workbench_category(bot.adapter_config),
                'starter_prompts': starter_prompts(bot.adapter_config),
                'avatar': workbench_avatar(bot.adapter_config),
            }
            for bot in digital_employees
        ] + [
            {**_bot_item(row, 'assistant'), 'category': None, 'starter_prompts': [], 'avatar': None}
            for row in own_assistants
        ]

    async def may_use(self, employee: WorkbenchEmployee, bot_uuid: str) -> bool:
        return any(bot['uuid'] == bot_uuid for bot in await self.usable_bots(employee))


def _bot_item(row, kind: str) -> dict:
    return {'uuid': row.uuid, 'name': row.name, 'description': row.description, 'kind': kind}


def workbench_category(config: dict) -> str | None:
    """The category a digital employee is grouped under on the workbench, or None."""
    value = config.get('workbench_category')
    return (value.strip() or None) if isinstance(value, str) else None


def starter_prompts(config: dict) -> list[str]:
    """The suggestions shown for a digital employee: trimmed, empty ones dropped, capped in count and length."""
    value = config.get('starter_prompts')
    if not isinstance(value, list):
        return []
    prompts = [item.strip()[:MAX_STARTER_PROMPT_LENGTH] for item in value if isinstance(item, str) and item.strip()]
    return prompts[:MAX_STARTER_PROMPTS]


def workbench_avatar(config: dict) -> str | None:
    """The picture of a digital employee: ``preset:<id>`` or ``image:<key>``, else None.

    Only a known preset or the key of an image uploaded through POST /api/v1/files/images passes,
    so the avatar route never reads any other stored object.
    """
    value = config.get('workbench_avatar')
    if not isinstance(value, str):
        return None
    kind, _, ref = value.strip().partition(':')
    if kind == 'preset' and ref in AVATAR_PRESETS:
        return f'preset:{ref}'
    if kind == 'image' and AVATAR_IMAGE_KEY.fullmatch(ref):
        # Stored keys end in a lower-case extension.
        stem, extension = ref.rsplit('.', 1)
        return f'image:{stem}.{extension.lower()}'
    return None
