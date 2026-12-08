"""Pictures of digital employees on the employee workbench (dev-docs/digital-employee/workbench.md, S1)."""

from __future__ import annotations

import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import quart
import sqlalchemy as sa
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.core import app as _app  # noqa: F401 - Load Core before the workbench modules, as the app does.
from langbot.pkg.api.http.controller.groups.workbench import WorkbenchRouterGroup
from langbot.pkg.api.http.service.workbench_account import (
    WorkbenchAccountService,
    WorkbenchEmployee,
    workbench_avatar,
)
from langbot.pkg.api.http.service.workbench_task import WorkbenchTaskService
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import BizSystemAssistant, BizSystemEmployee
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys
from langbot.pkg.persistence.mgr import PersistenceManager

# Made-up identities: nothing here names a real employee, bot or Workspace.
WORKSPACE = str(uuid.uuid4())
EMPLOYEE = WorkbenchEmployee(workspace_uuid=WORKSPACE, user_id='demo-0001', user_name='演示员工甲')
# A key of the shape POST /api/v1/files/images returns, with made-up digests.
IMAGE_KEY = f'v1/{"a" * 24}/{WORKSPACE}/1/upload_image/{"b" * 32}/{"c" * 64}.png'
IMAGE = b'\x89PNG demo'

PICTURED = str(uuid.uuid4())  # open to everyone, with an uploaded picture
PRESET = str(uuid.uuid4())  # open to everyone, with a preset
PLAIN = str(uuid.uuid4())  # open to everyone, hosts the employee's assistant, no picture
ASSISTANT = str(uuid.uuid4())  # the employee's personal assistant
RESTRICTED = str(uuid.uuid4())  # assigned employees only, not assigned to this one, with a picture


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


def bot(bot_uuid: str, name: str, adapter_config: dict, adapter: str = 'bizsystem') -> dict:
    return {
        'uuid': bot_uuid,
        'workspace_uuid': WORKSPACE,
        'name': name,
        'description': '',
        'adapter': adapter,
        'adapter_config': adapter_config,
        'enable': True,
    }


@pytest.fixture
async def ap(tmp_path):
    """Core's persistence on SQLite with one employee, four digital employees and an assistant."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "avatar.db"}')
    sa.event.listen(engine.sync_engine, 'connect', _enable_foreign_keys)
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            sa.insert(Workspace).values(
                uuid=WORKSPACE, instance_uuid='instance', name='Workspace', slug='workspace', source='cloud_projection'
            )
        )
        await conn.execute(
            sa.insert(BizSystemEmployee).values(
                workspace_uuid=WORKSPACE, user_id=EMPLOYEE.user_id, user_name=EMPLOYEE.user_name
            )
        )
        await conn.execute(
            sa.insert(Bot),
            [
                bot(PICTURED, '演示数字员工甲', {'workbench_avatar': f'image:{IMAGE_KEY}'}),
                bot(PRESET, '演示数字员工乙', {'workbench_avatar': 'preset:qa'}),
                bot(PLAIN, '演示数字员工丙', {'personal_assistant': True}),
                bot(ASSISTANT, '演示个人助手', {'workbench_avatar': 'preset:qa'}, adapter='weixin'),
                bot(
                    RESTRICTED,
                    '演示数字员工丁',
                    {'employee_access': 'assigned', 'workbench_avatar': f'image:{IMAGE_KEY}'},
                ),
            ],
        )
        await conn.execute(
            sa.insert(BizSystemAssistant).values(
                workspace_uuid=WORKSPACE,
                host_bot_uuid=PLAIN,
                user_id=EMPLOYEE.user_id,
                bot_uuid=ASSISTANT,
                pipeline_uuid=str(uuid.uuid4()),
            )
        )
    ap = SimpleNamespace(
        persistence_mgr=CorePersistence(engine),
        storage_mgr=SimpleNamespace(resolve_public_object=AsyncMock(return_value=IMAGE)),
    )
    ap.workbench_account_service = WorkbenchAccountService(ap)
    ap.workbench_task_service = WorkbenchTaskService(ap)
    yield ap
    await engine.dispose()


# -- the configured value -------------------------------------------------------------------------


@pytest.mark.parametrize(
    'value,avatar',
    [
        ('preset:qa', 'preset:qa'),
        ('  preset:support ', 'preset:support'),
        (f'image:{IMAGE_KEY}', f'image:{IMAGE_KEY}'),
        (f'image:{IMAGE_KEY[:-3]}JPEG', f'image:{IMAGE_KEY[:-3]}jpeg'),
    ],
)
def test_a_preset_or_an_uploaded_image_is_the_avatar(value, avatar):
    assert workbench_avatar({'workbench_avatar': value}) == avatar


@pytest.mark.parametrize(
    'value',
    [
        'preset:ceo',
        'preset:QA',
        'preset:',
        'qa',
        '',
        'image:../x.png',
        'image:a/b.png',
        f'image:{uuid.uuid4()}.png',
        f'image:{IMAGE_KEY[:-3]}svg',
        f'image:{IMAGE_KEY}.html',
        f'image:{IMAGE_KEY.replace("/upload_image/", "/upload_document/")}',
        f'image:{IMAGE_KEY.replace("/upload_image/", "/../")}',
        f'image:/{IMAGE_KEY}',
        f'IMAGE:{IMAGE_KEY}',
        None,
        42,
        ['preset:qa'],
        {'preset': 'qa'},
    ],
)
def test_anything_else_is_no_avatar(value):
    assert workbench_avatar({'workbench_avatar': value}) is None


def test_a_bot_without_the_field_has_no_avatar():
    assert workbench_avatar({}) is None


async def test_the_usable_bots_carry_their_avatar(ap):
    bots = await ap.workbench_account_service.usable_bots(EMPLOYEE)

    assert {item['uuid']: (item['kind'], item['avatar']) for item in bots} == {
        PICTURED: ('digital_employee', f'image:{IMAGE_KEY}'),
        PRESET: ('digital_employee', 'preset:qa'),
        PLAIN: ('digital_employee', None),
        ASSISTANT: ('assistant', None),
    }


# -- the picture route ----------------------------------------------------------------------------


@pytest.fixture
async def client(ap):
    app = quart.Quart(__name__)
    account = SimpleNamespace(uuid='account-1', user='demo@employee.invalid')
    ap.user_service = SimpleNamespace(get_authenticated_account=AsyncMock(return_value=account))
    ap.workbench_account_service.current_employee = AsyncMock(return_value=EMPLOYEE)
    router = WorkbenchRouterGroup(ap, app)
    await router.initialize()
    return app.test_client()


HEADERS = {'Authorization': 'Bearer demo-token'}


def avatar_path(bot_uuid: str) -> str:
    return f'/api/v1/workbench/bots/{bot_uuid}/avatar'


async def test_the_uploaded_picture_of_a_usable_bot_is_served(ap, client):
    response = await client.get(avatar_path(PICTURED), headers=HEADERS)

    assert response.status_code == 200 and await response.get_data() == IMAGE
    assert response.headers['Content-Type'] == 'image/png'
    assert response.headers['Cache-Control'] == 'private, max-age=3600'
    assert response.headers['X-Content-Type-Options'] == 'nosniff'
    ap.storage_mgr.resolve_public_object.assert_awaited_once_with(IMAGE_KEY, expected_owner_type='upload_image')


async def test_a_webp_picture_is_served_as_webp(ap, client):
    webp = f'{IMAGE_KEY[:-3]}webp'
    async with ap.persistence_mgr.get_db_engine().begin() as conn:
        await conn.execute(
            sa.update(Bot).where(Bot.uuid == PICTURED).values(adapter_config={'workbench_avatar': f'image:{webp}'})
        )

    response = await client.get(avatar_path(PICTURED), headers=HEADERS)

    assert response.status_code == 200 and response.headers['Content-Type'] == 'image/webp'
    ap.storage_mgr.resolve_public_object.assert_awaited_once_with(webp, expected_owner_type='upload_image')


@pytest.mark.parametrize('bot_uuid', [PRESET, PLAIN, ASSISTANT])
async def test_a_bot_without_an_uploaded_picture_has_none_to_serve(ap, client, bot_uuid):
    response = await client.get(avatar_path(bot_uuid), headers=HEADERS)

    assert response.status_code == 404 and (await response.get_json())['code'] == 'avatar_not_found'
    ap.storage_mgr.resolve_public_object.assert_not_awaited()


async def test_a_picture_missing_from_storage_is_not_found(ap, client):
    ap.storage_mgr.resolve_public_object.return_value = None

    response = await client.get(avatar_path(PICTURED), headers=HEADERS)

    assert response.status_code == 404 and (await response.get_json())['code'] == 'avatar_not_found'


@pytest.mark.parametrize('bot_uuid', [RESTRICTED, str(uuid.uuid4())])
async def test_the_picture_of_a_bot_the_employee_may_not_use_is_refused(ap, client, bot_uuid):
    response = await client.get(avatar_path(bot_uuid), headers=HEADERS)

    assert response.status_code == 403 and (await response.get_json())['code'] == 'not_assigned'
    ap.storage_mgr.resolve_public_object.assert_not_awaited()


async def test_the_picture_needs_a_signed_in_employee(client):
    response = await client.get(avatar_path(PICTURED))

    assert response.status_code == 401
