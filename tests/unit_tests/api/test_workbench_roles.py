"""Employee roles grant digital employees (dev-docs/digital-employee/employee-roles.md)."""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import Mock

import pytest
import sqlalchemy as sa
from pydantic import TypeAdapter, ValidationError
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.core import app as _app  # noqa: F401 - Load Core before the services, as the app does.
from langbot.pkg.api.application.service_operations import operations
from langbot.pkg.api.http.service.workbench_account import WorkbenchAccountService, WorkbenchEmployee
from langbot.pkg.api.http.service.workbench_run import WorkbenchError
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import BizSystemEmployee, BizSystemEmployeeRole, BizSystemRole
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys
from langbot.pkg.persistence.mgr import PersistenceManager

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
OTHER_WORKSPACE = str(uuid.uuid4())
OPEN_BOT = 'bot-open'
GRANTED_BOT = 'bot-granted'
WEB_BOT = 'bot-web'
FOREIGN_BOT = 'bot-foreign'
USER_ID = 'demo-0001'
OTHER_USER_ID = 'demo-0002'


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


def bot(uuid_: str, name: str, workspace: str = WORKSPACE, adapter: str = 'bizsystem', **config) -> dict:
    return {
        'uuid': uuid_,
        'workspace_uuid': workspace,
        'name': name,
        'description': '',
        'adapter': adapter,
        'adapter_config': config,
        'enable': True,
    }


@pytest.fixture
async def ap(tmp_path):
    """Core's persistence on SQLite, enforcing foreign keys as Core does, with two employees and four bots."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "roles.db"}')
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
            sa.insert(BizSystemEmployee),
            [
                {'workspace_uuid': WORKSPACE, 'user_id': USER_ID, 'user_name': '演示员工甲'},
                {'workspace_uuid': WORKSPACE, 'user_id': OTHER_USER_ID, 'user_name': '演示员工乙'},
                {'workspace_uuid': OTHER_WORKSPACE, 'user_id': USER_ID, 'user_name': '别处的员工'},
            ],
        )
        await conn.execute(
            sa.insert(Bot),
            [
                bot(OPEN_BOT, '演示开放助手'),
                bot(GRANTED_BOT, '演示质检助手', employee_access='assigned'),
                bot(WEB_BOT, '演示网页助手', adapter='websocket'),
                bot(FOREIGN_BOT, '别处的助手', workspace=OTHER_WORKSPACE, employee_access='assigned'),
            ],
        )
    ap = SimpleNamespace(persistence_mgr=CorePersistence(engine))
    ap.workbench_account_service = WorkbenchAccountService(ap)
    ap.workbench_account_service.require_local = Mock()
    yield ap
    await engine.dispose()


def delete_role_before(ap, kind: type, role_id: int) -> None:
    """Delete the role from another connection just before the service's first statement of this kind runs."""
    execute = ap.persistence_mgr.execute_async

    async def racing(statement, *args, **kwargs):
        if isinstance(statement, kind):
            ap.persistence_mgr.execute_async = execute
            async with ap.persistence_mgr.get_db_engine().begin() as conn:
                await conn.execute(sa.delete(BizSystemRole).where(BizSystemRole.id == role_id))
        return await execute(statement, *args, **kwargs)

    ap.persistence_mgr.execute_async = racing


async def test_a_role_grants_its_bots_to_its_holders_only(ap):
    service = ap.workbench_account_service
    employee = WorkbenchEmployee(WORKSPACE, USER_ID, '演示员工甲')
    assert [item['uuid'] for item in await service.usable_bots(employee)] == [OPEN_BOT]

    role = (await service.create_role(WORKSPACE, ' 质检员 '))['role']
    assert role == {'id': role['id'], 'name': '质检员', 'bots': [], 'members': 0}
    role = (await service.set_role_bots(WORKSPACE, role['id'], [GRANTED_BOT, GRANTED_BOT]))['role']
    assert role['bots'] == [{'uuid': GRANTED_BOT, 'name': '演示质检助手'}]
    assert await service.set_employee_roles(WORKSPACE, USER_ID, [role['id']]) == {
        'roles': [{'id': role['id'], 'name': '质检员'}]
    }

    assert [item['uuid'] for item in await service.usable_bots(employee)] == [OPEN_BOT, GRANTED_BOT]
    other = WorkbenchEmployee(WORKSPACE, OTHER_USER_ID, '演示员工乙')
    assert [item['uuid'] for item in await service.usable_bots(other)] == [OPEN_BOT]
    employees = {item['user_id']: item for item in (await service.list_employees(WORKSPACE))['employees']}
    assert (employees[USER_ID]['roles'], employees[USER_ID]['bots']) == (
        [{'id': role['id'], 'name': '质检员'}],
        [{'uuid': GRANTED_BOT, 'name': '演示质检助手'}],
    )
    assert (employees[OTHER_USER_ID]['roles'], employees[OTHER_USER_ID]['bots']) == ([], [])
    assert (await service.list_roles(WORKSPACE))['roles'] == [{**role, 'members': 1}]

    # Replacing the set takes the bot away again.
    await service.set_role_bots(WORKSPACE, role['id'], [])
    assert [item['uuid'] for item in await service.usable_bots(employee)] == [OPEN_BOT]
    await service.set_employee_roles(WORKSPACE, USER_ID, [])
    assert (await service.list_roles(WORKSPACE))['roles'][0]['members'] == 0


async def test_role_names_are_unique_and_checked_like_department_names(ap):
    service = ap.workbench_account_service
    first = (await service.create_role(WORKSPACE, '质检员'))['role']
    second = (await service.create_role(WORKSPACE, '采购员'))['role']
    # Another Workspace may use the same name.
    await service.create_role(OTHER_WORKSPACE, '质检员')
    for call in (service.create_role(WORKSPACE, '质检员'), service.rename_role(WORKSPACE, second['id'], '质检员')):
        with pytest.raises(WorkbenchError) as raised:
            await call
        assert (raised.value.status, raised.value.code) == (409, 'role_exists')
    for name in ('', '质检' + chr(0x200B) + '员', 'x' * 101):
        with pytest.raises(WorkbenchError) as raised:
            await service.create_role(WORKSPACE, name)
        assert (raised.value.status, raised.value.code) == (400, 'bad_request')
    assert (await service.rename_role(WORKSPACE, first['id'], '质量员'))['role']['name'] == '质量员'
    assert [role['name'] for role in (await service.list_roles(WORKSPACE))['roles']] == ['质量员', '采购员']


async def test_only_business_system_bots_of_the_workspace_are_granted(ap):
    service = ap.workbench_account_service
    role = (await service.create_role(WORKSPACE, '质检员'))['role']
    for bots in ([WEB_BOT], [FOREIGN_BOT], ['missing-bot'], [GRANTED_BOT, WEB_BOT]):
        with pytest.raises(WorkbenchError) as raised:
            await service.set_role_bots(WORKSPACE, role['id'], bots)
        assert (raised.value.status, raised.value.code) == (400, 'invalid_bot')
    assert (await service.list_roles(WORKSPACE))['roles'][0]['bots'] == []


async def test_a_granted_bot_moved_to_another_adapter_leaves_the_role_editable(ap):
    service = ap.workbench_account_service
    role = (await service.create_role(WORKSPACE, '质检员'))['role']
    await service.set_role_bots(WORKSPACE, role['id'], [GRANTED_BOT])
    await ap.persistence_mgr.execute_async(sa.update(Bot).where(Bot.uuid == GRANTED_BOT).values(adapter='websocket'))

    # The role no longer lists it, so the WebUI resubmits the set without it.
    assert (await service.list_roles(WORKSPACE))['roles'][0]['bots'] == []
    assert (await service.set_role_bots(WORKSPACE, role['id'], [OPEN_BOT]))['role']['bots'] == [
        {'uuid': OPEN_BOT, 'name': '演示开放助手'}
    ]


async def test_a_role_or_employee_of_another_workspace_is_not_found(ap):
    service = ap.workbench_account_service
    foreign = (await service.create_role(OTHER_WORKSPACE, '别处的角色'))['role']
    calls = (
        service.rename_role(WORKSPACE, foreign['id'], '改名'),
        service.delete_role(WORKSPACE, foreign['id']),
        service.set_role_bots(WORKSPACE, foreign['id'], []),
        service.set_employee_roles(WORKSPACE, USER_ID, [foreign['id']]),
    )
    for call in calls:
        with pytest.raises(WorkbenchError) as raised:
            await call
        assert (raised.value.status, raised.value.code) == (404, 'role_not_found')
    with pytest.raises(WorkbenchError) as raised:
        await service.set_employee_roles(WORKSPACE, 'never-signed-in', [])
    assert (raised.value.status, raised.value.code) == (404, 'employee_not_found')


async def test_the_database_refuses_a_grant_across_workspaces(ap):
    foreign = (await ap.workbench_account_service.create_role(OTHER_WORKSPACE, '别处的角色'))['role']
    with pytest.raises(sa.exc.IntegrityError):
        await ap.persistence_mgr.execute_async(
            sa.insert(BizSystemEmployeeRole).values(workspace_uuid=WORKSPACE, user_id=USER_ID, role_id=foreign['id'])
        )


async def test_a_deleted_role_id_is_not_handed_out_again(ap):
    service = ap.workbench_account_service
    first = (await service.create_role(WORKSPACE, '质检员'))['role']
    await service.delete_role(WORKSPACE, first['id'])
    second = (await service.create_role(WORKSPACE, '采购员'))['role']
    assert second['id'] > first['id']


@pytest.mark.parametrize('method', ['set_role_bots', 'set_employee_roles'])
async def test_changing_a_role_deleted_meanwhile_answers_404(ap, method):
    service = ap.workbench_account_service
    role = (await service.create_role(WORKSPACE, '质检员'))['role']
    delete_role_before(ap, sa.Delete, role['id'])

    with pytest.raises(WorkbenchError) as raised:
        if method == 'set_role_bots':
            await service.set_role_bots(WORKSPACE, role['id'], [GRANTED_BOT])
        else:
            await service.set_employee_roles(WORKSPACE, USER_ID, [role['id']])
    assert (raised.value.status, raised.value.code) == (404, 'role_not_found')


async def test_renaming_a_role_deleted_meanwhile_answers_404(ap):
    service = ap.workbench_account_service
    role = (await service.create_role(WORKSPACE, '质检员'))['role']
    delete_role_before(ap, sa.Select, role['id'])

    with pytest.raises(WorkbenchError) as raised:
        await service.rename_role(WORKSPACE, role['id'], '质量员')
    assert (raised.value.status, raised.value.code) == (404, 'role_not_found')


async def test_departments_no_longer_list_bots(ap):
    service = ap.workbench_account_service
    created = await service.create_department(WORKSPACE, '质量部')
    assert created == {'id': created['id'], 'name': '质量部', 'employee_count': 0}
    assert (await service.list_departments(WORKSPACE))['departments'] == [created]


async def test_the_role_operations_take_and_return_the_http_shapes(ap):
    specs = {spec.operation_id: spec for spec in operations()}

    async def run(operation_id: str, payload: dict):
        spec = specs[operation_id]
        result = await spec.handler(ap, WORKSPACE, spec.input_type.model_validate(payload))
        return TypeAdapter(spec.output_type).validate_python(result, strict=True)

    role = (await run('workbench.roles.create', {'name': '质检员'}))['role']
    role = (await run('workbench.roles.set_bots', {'role_id': role['id'], 'bot_uuids': [GRANTED_BOT]}))['role']
    held = await run('workbench.employees.set_roles', {'user_id': USER_ID, 'role_ids': [role['id']]})
    listed = await run('workbench.roles.list', {})
    assert held == {'roles': [{'id': role['id'], 'name': '质检员'}]}
    assert listed == {
        'roles': [
            {'id': role['id'], 'name': '质检员', 'bots': [{'uuid': GRANTED_BOT, 'name': '演示质检助手'}], 'members': 1}
        ]
    }
    assert await run('workbench.roles.delete', {'role_id': role['id']}) == {}
    for operation_id, payload in (
        ('workbench.employees.set_roles', {'user_id': USER_ID, 'role_ids': ['1']}),
        ('workbench.roles.set_bots', {'role_id': 1, 'bot_uuids': [1]}),
    ):
        with pytest.raises(ValidationError):
            specs[operation_id].input_type.model_validate(payload)
