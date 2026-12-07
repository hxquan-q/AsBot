"""Departments of business system employees (dev-docs/digital-employee/workbench-phase8.md)."""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import pytest
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.core import app as _app  # noqa: F401 - Load Core before the services, as the app does.
from langbot.pkg.api.http.service.bot import BotService
from langbot.pkg.api.http.service.workbench_account import WorkbenchAccountService
from langbot.pkg.api.http.service.workbench_run import WorkbenchError
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import BizSystemDepartment, BizSystemEmployee
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys
from langbot.pkg.persistence.mgr import PersistenceManager
from langbot.pkg.workspace.errors import WorkspaceNotFoundError

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
OTHER_WORKSPACE = str(uuid.uuid4())
BOT = str(uuid.uuid4())
USER_ID = 'demo-0001'


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


@pytest.fixture
async def ap(tmp_path):
    """Core's persistence on SQLite, enforcing foreign keys as Core does, with one employee and one bot."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "departments.db"}')
    sa.event.listen(engine.sync_engine, 'connect', _enable_foreign_keys)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        for workspace in (WORKSPACE, OTHER_WORKSPACE):
            await conn.execute(
                sa.insert(Workspace).values(
                    uuid=workspace, instance_uuid='instance', name=workspace, slug=workspace, source='cloud_projection'
                )
            )
        await conn.execute(
            sa.insert(BizSystemEmployee).values(workspace_uuid=WORKSPACE, user_id=USER_ID, user_name='演示员工甲')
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
    ap = SimpleNamespace(persistence_mgr=CorePersistence(engine))
    ap.workbench_account_service = WorkbenchAccountService(ap)
    ap.workbench_account_service.require_local = Mock()
    yield ap
    await engine.dispose()


async def add_department(ap, name: str, workspace: str = WORKSPACE) -> int:
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        return (
            await conn.execute(
                sa.insert(BizSystemDepartment)
                .values(workspace_uuid=workspace, name=name)
                .returning(BizSystemDepartment.id)
            )
        ).scalar_one()


def delete_before(ap, kind: type, department: int) -> None:
    """Delete the department just before the service's first statement of this kind runs."""
    execute = ap.persistence_mgr.execute_async

    async def racing(statement, *args, **kwargs):
        if isinstance(statement, kind):
            ap.persistence_mgr.execute_async = execute
            await execute(sa.delete(BizSystemDepartment).where(BizSystemDepartment.id == department))
        return await execute(statement, *args, **kwargs)

    ap.persistence_mgr.execute_async = racing


@pytest.mark.parametrize('name', ['质量\n部', '质量\u200b部', '\x07质量部', '质量\u2028部'])
async def test_a_department_name_with_a_control_or_invisible_character_is_refused(ap, name):
    with pytest.raises(WorkbenchError) as raised:
        await ap.workbench_account_service.create_department(WORKSPACE, name)
    assert (raised.value.status, raised.value.code) == (400, 'bad_request')


async def test_a_department_name_keeps_spaces_of_any_width_inside_and_drops_them_around(ap):
    created = await ap.workbench_account_service.create_department(WORKSPACE, ' 质量\u3000一部  ')
    assert created['name'] == '质量\u3000一部'


async def test_moving_an_employee_into_a_department_deleted_meanwhile_answers_404(ap):
    department = await add_department(ap, '演示部门')
    delete_before(ap, sa.Update, department)

    with pytest.raises(WorkbenchError) as raised:
        await ap.workbench_account_service.set_employee_department(WORKSPACE, USER_ID, department)
    assert (raised.value.status, raised.value.code) == (404, 'department_not_found')


async def test_renaming_a_department_deleted_meanwhile_answers_404(ap):
    department = await add_department(ap, '演示部门')
    service = ap.workbench_account_service
    list_departments = service.list_departments

    async def deleted_first(context):
        await ap.persistence_mgr.execute_async(
            sa.delete(BizSystemDepartment).where(BizSystemDepartment.id == department)
        )
        return await list_departments(context)

    service.list_departments = deleted_first

    with pytest.raises(WorkbenchError) as raised:
        await service.rename_department(WORKSPACE, department, '演示部门二')
    assert (raised.value.status, raised.value.code) == (404, 'department_not_found')


async def test_assigning_a_bot_to_a_department_deleted_meanwhile_answers_404(ap):
    department = await add_department(ap, '演示部门')
    bots = BotService(ap)
    bots._require_bizsystem_bot = AsyncMock()
    delete_before(ap, sa.Insert, department)

    with pytest.raises(WorkspaceNotFoundError):
        await bots.assign_bot_department(WORKSPACE, BOT, department)


async def test_the_employee_list_ignores_a_department_of_another_workspace(ap):
    # The key refers to the department's id only, so nothing in the database stops this row.
    foreign = await add_department(ap, '别的工作区的部门', workspace=OTHER_WORKSPACE)
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.update(BizSystemEmployee).where(BizSystemEmployee.user_id == USER_ID).values(department_id=foreign)
        )

    employees = (await ap.workbench_account_service.list_employees(WORKSPACE))['employees']
    assert [(employee['user_id'], employee['department']) for employee in employees] == [(USER_ID, None)]
