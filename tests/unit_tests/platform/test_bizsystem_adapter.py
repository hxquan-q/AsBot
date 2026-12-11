"""Unit coverage for the embedded business system adapter (unified webhook mode)."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import datetime
import hashlib
import hmac
import io
import json
import pathlib
import time
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock, Mock

import jwt
import pytest
import quart
import sqlalchemy as sa
import yaml
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from PIL import Image as PILImage
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.agent.runner.reply_stream import ReplyStreamRequest, ReplyStreamSession
from langbot.pkg.agent.runner.transcript_store import TranscriptStore
from langbot.pkg.api.application.contracts import ApplicationAPIException
from langbot.pkg.api.context import ExecutionContext
from langbot.pkg.api.http.service import bizsystem_assistant
from langbot.pkg.api.http.service.bizsystem_assistant import AssistantError, BizSystemAssistantService, current_month
from langbot.pkg.api.http.service.bot import BotService
from langbot.pkg.api.http.service.monitoring import MonitoringService
from langbot.pkg.api.secrets import redact_secrets
from langbot.pkg.discover.engine import Component
from langbot.pkg.entity.persistence.agent_run import AgentRun, AgentRunEvent
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bizsystem import (
    BizSystemAssistant,
    BizSystemAssistantMCPServer,
    BizSystemAssistantUsage,
    BizSystemEmployee,
    BizSystemEmployeeRole,
    BizSystemRole,
    BizSystemRoleBot,
)
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.mcp import MCPServer
from langbot.pkg.entity.persistence.monitoring import MonitoringSession
from langbot.pkg.entity.persistence.pipeline import LegacyPipeline
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.i18n import language_scope
from langbot.pkg.persistence.databases.sqlite import _enable_foreign_keys
from langbot.pkg.persistence.mgr import PersistenceManager
from langbot.pkg.pipeline import entities as pipeline_entities
from langbot.pkg.pipeline.ratelimit.assistant_quota import AssistantQuota
from langbot.pkg.platform.adapters.bizsystem import turns
from langbot.pkg.platform.adapters.bizsystem.adapter import BizSystemAdapter
from langbot.pkg.platform.adapters.bizsystem.message_converter import transcript_text
from langbot.pkg.platform.botmgr import RuntimeBot
from langbot.pkg.platform.processing_indicator import processing_indicator
from langbot.pkg.provider.tools.loaders.mcp import PERSONAL_MCP_SERVER_PREFIX, MCPLoader, RuntimeMCPSession
from langbot.pkg.utils.outbound_url import UnsafeOutboundUrlError
from langbot.pkg.workspace.errors import WorkspaceNotFoundError
from langbot_plugin.api.definition.abstract.platform.event_logger import AbstractEventLogger
from langbot_plugin.api.entities.builtin.pipeline.query import Query
from langbot_plugin.api.entities.builtin.platform import entities as platform_entities
from langbot_plugin.api.entities.builtin.platform import events as platform_events
from langbot_plugin.api.entities.builtin.platform import message as platform_message
from langbot_plugin.api.entities.builtin.platform.errors import NotSupportedError

MANIFEST = 'pkg/platform/adapters/bizsystem/manifest.yaml'
SOURCE_ROOT = pathlib.Path(__file__).parents[3] / 'src/langbot'
BOT_UUID = 'bot-uuid'
WORKSPACE = 'workspace-uuid'


def _pem_pair(private_key) -> tuple[str, str]:
    private = private_key.private_bytes(
        serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()
    )
    public = private_key.public_key().public_bytes(
        serialization.Encoding.PEM, serialization.PublicFormat.SubjectPublicKeyInfo
    )
    return private.decode(), public.decode()


PRIVATE_KEY, PUBLIC_KEY = _pem_pair(rsa.generate_private_key(public_exponent=65537, key_size=2048))
OTHER_PRIVATE_KEY, _ = _pem_pair(rsa.generate_private_key(public_exponent=65537, key_size=2048))


def token(key: str = PRIVATE_KEY, **claims) -> str:
    payload = {'sub': '1001', 'name': '张三', 'exp': int(time.time()) + 600, **claims}
    return jwt.encode({k: v for k, v in payload.items() if v is not None}, key, algorithm='RS256')


def hs256_with_public_key(payload: dict) -> str:
    """An HS256 token whose HMAC secret is the public key text (PyJWT refuses to build one)."""

    def part(data: bytes) -> str:
        return base64.urlsafe_b64encode(data).rstrip(b'=').decode()

    signing_input = f'{part(json.dumps({"alg": "HS256", "typ": "JWT"}).encode())}.{part(json.dumps(payload).encode())}'
    signature = hmac.new(PUBLIC_KEY.encode(), signing_input.encode(), hashlib.sha256).digest()
    return f'{signing_input}.{part(signature)}'


def bearer(value: str | None = None) -> dict:
    return {'Authorization': f'Bearer {value or token()}'}


class FakeRuntime:
    """The RuntimeBot surface the adapter uses."""

    def __init__(self, target_type: str = 'agent'):
        self.bot_entity = SimpleNamespace(uuid=BOT_UUID, name='车间助手')
        self.execution_context = ExecutionContext(
            instance_uuid='instance', workspace_uuid=WORKSPACE, placement_generation=0
        )
        self.route = {'target_type': target_type}
        # Every verified request registers its user. History and reset need Core's stores and
        # the employee checks need Core's BotService; the ``stored`` and ``employees`` fixtures
        # provide them.
        self.ap = SimpleNamespace(bot_service=SimpleNamespace(register_bizsystem_employee=AsyncMock()))

    def diagnose_eba_event_binding(self, event, event_type):
        return self.route, []


def build_adapter(target_type: str = 'agent', **config) -> BizSystemAdapter:
    manifest = yaml.safe_load((SOURCE_ROOT / MANIFEST).read_text(encoding='utf-8'))
    adapter_class = Component('builtin', manifest, MANIFEST).get_python_component_class()
    assert adapter_class is BizSystemAdapter
    adapter = adapter_class({'jwt_public_key': PUBLIC_KEY, **config}, AsyncMock(spec=AbstractEventLogger))
    adapter.bind_runtime(FakeRuntime(target_type))
    return adapter


def client_for(adapter: BizSystemAdapter):
    app = quart.Quart(__name__)

    @app.route(f'/bots/{BOT_UUID}/<path:path>', methods=['GET', 'POST'])
    async def webhook(path: str):
        return await adapter.handle_unified_webhook(BOT_UUID, path, quart.request)

    return app.test_client()


def test_private_library_reply_only_reaches_its_original_turn():
    from langbot.pkg.platform.adapters.bizsystem.turns import Channel

    adapter = build_adapter()
    channel = adapter.channels['employee'] = Channel()

    def event(message_id, library=None):
        return SimpleNamespace(
            message_id=message_id,
            sender=SimpleNamespace(id='employee'),
            source_platform_object=SimpleNamespace(message_id=message_id, personal_library=library),
        )

    private = channel.open('private', queued=False, private_library=True)
    assert adapter._reply_turn(event('private', 'A')) is private
    assert adapter._reply_turn(event('previous')) is None
    normal = channel.open('next', queued=False)
    assert adapter._reply_turn(event('private', 'A')) is None
    assert adapter._reply_turn(event('next')) is normal


@pytest.mark.asyncio
@pytest.mark.parametrize('supports', [True, False])
async def test_personal_routing_uses_capability_and_records_failures(supports):
    from langbot.pkg.platform.botmgr import RuntimeBot

    # The configured Runner has a different publisher/name; its capability alone
    # decides eligibility after resolving the authorized adapter event.
    binding = SimpleNamespace(runner_id='plugin:fixture/IndependentReader/default')
    event = SimpleNamespace(type='message.received', source_platform_object=SimpleNamespace(personal_library='A'))
    read = AsyncMock(return_value={'sources': [], 'model': None})
    adapter = SimpleNamespace(personal_answer_context=read)
    metadata = {'personal_library_answers': True} if supports else {}
    registry = SimpleNamespace(get=AsyncMock(return_value=SimpleNamespace(raw_manifest={'metadata': metadata})))
    delivered = []

    async def run(envelope, selected, adapter_context):
        delivered.append((selected.runner_id, adapter_context['_personal_library_answer']))
        yield None

    runtime = SimpleNamespace(
        _eba_event_to_agent_envelope=lambda *_: SimpleNamespace(input=SimpleNamespace(text='fixture')),
        _route_ref=RuntimeBot._route_ref,
        _record_event_route_trace=AsyncMock(),
        execution_context=object(),
        ap=SimpleNamespace(agent_run_orchestrator=SimpleNamespace(registry=registry, run=run)),
    )
    await RuntimeBot._deliver_runner_event(
        runtime, event, adapter, 'run', {'target_type': 'agent', 'target_uuid': 'agent'}, binding, None
    )
    trace = runtime._record_event_route_trace.await_args.kwargs
    if supports:
        assert delivered == [(binding.runner_id, {'sources': [], 'model': None})]
        assert trace['status'] == 'delivered'
    else:
        read.assert_not_awaited()
        assert not delivered and trace['status'] == 'failed' and trace['failure_code'] == 'runner_failed'
        assert 'upgrade the Runner' in trace['text']


class ReplyStream:
    """Reads the SSE response of POST /messages event by event."""

    def __init__(self, client, text: str = '查一下工单 MO-1', headers: dict | None = None):
        self._request = client.request(f'/bots/{BOT_UUID}/messages', method='POST', headers=headers or bearer())
        self._body = json.dumps({'text': text}).encode()
        self._buffer = b''

    async def __aenter__(self) -> ReplyStream:
        self._connection = await self._request.__aenter__()
        await self._connection.send(self._body)
        await self._connection.send_complete()
        return self

    async def __aexit__(self, *exc_info) -> None:
        await self._request.__aexit__(*exc_info)

    async def leave(self) -> None:
        """Disconnect the way a closed page does; leaving the context alone waits for the stream to end."""
        await self._connection.disconnect()

    async def _next_event(self) -> tuple[str, dict]:
        while True:
            while b'\n\n' not in self._buffer:
                self._buffer += await self._connection.receive()
            block, self._buffer = self._buffer.split(b'\n\n', 1)
            if block.startswith(b':'):
                continue
            name, data = block.decode().split('\n', 1)
            return name.removeprefix('event: '), json.loads(data.removeprefix('data: '))

    async def event(self, timeout: float = 2) -> tuple[str, dict]:
        """Next SSE event within ``timeout``; keepalive comments are skipped."""
        return await asyncio.wait_for(self._next_event(), timeout)

    async def events_until_end(self) -> list[tuple[str, dict]]:
        collected = []
        while not collected or collected[-1][0] not in ('done', 'error'):
            collected.append(await self.event())
        return collected

    async def assert_open(self, wait: float = 0.15) -> None:
        with pytest.raises(asyncio.TimeoutError):
            await self.event(timeout=wait)


def envelope():
    return SimpleNamespace(delivery=SimpleNamespace(reply_target={}, surface='platform', platform_capabilities={}))


async def stream_reply(adapter, event, *snapshots: str) -> None:
    """Reply the way an Agent run does: through Core's reply stream."""
    session = ReplyStreamSession(envelope(), adapter, event)
    stream_id = uuid.uuid4()
    for snapshot in snapshots[:-1]:
        await session.apply(ReplyStreamRequest(stream_id=stream_id, operation='update', text=snapshot))
    await session.apply(ReplyStreamRequest(stream_id=stream_id, operation='finish', text=snapshots[-1]))


def agent_listener(*snapshots: str, received: list | None = None):
    async def listener(event, adapter):
        if received is not None:
            received.append(event)
        async with processing_indicator(adapter, 'person', str(event.chat_id)):
            await stream_reply(adapter, event, *snapshots)

    return listener


# -- manifest and configuration ------------------------------------------------


def test_manifest_matches_the_adapter():
    manifest = yaml.safe_load((SOURCE_ROOT / MANIFEST).read_text(encoding='utf-8'))
    adapter = build_adapter()
    assert manifest['metadata']['name'] == 'bizsystem'
    assert manifest['spec']['supported_events'] == adapter.get_supported_events()
    apis = manifest['spec']['supported_apis']
    assert sorted(apis['required'] + apis['optional']) == sorted(adapter.get_supported_apis())
    assert any(field['type'] == 'webhook-url' for field in manifest['spec']['config'])
    assert (SOURCE_ROOT / MANIFEST).with_name(manifest['metadata']['icon']).is_file()


def test_adapter_requires_an_rsa_public_key():
    logger = AsyncMock(spec=AbstractEventLogger)
    with pytest.raises(ValueError, match='jwt_public_key'):
        BizSystemAdapter({}, logger)
    with pytest.raises(ValueError, match='PEM public key'):
        BizSystemAdapter({'jwt_public_key': 'not a key'}, logger)
    _, ec_public = _pem_pair(ec.generate_private_key(ec.SECP256R1()))
    with pytest.raises(ValueError, match='RSA public key'):
        BizSystemAdapter({'jwt_public_key': ec_public}, logger)


# -- authentication ------------------------------------------------------------


@pytest.mark.asyncio
async def test_session_names_the_bot_and_the_token_user():
    response = await client_for(build_adapter()).get(f'/bots/{BOT_UUID}/session', headers=bearer())
    assert response.status_code == 200
    assert (await response.get_json())['data'] == {
        'bot': {'name': '车间助手'},
        'user': {'id': '1001', 'name': '张三'},
    }


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'headers',
    [
        {},
        {'Authorization': 'Basic abc'},
        {'Authorization': 'Bearer not-a-token'},
        bearer(token(OTHER_PRIVATE_KEY)),
        bearer(token(exp=int(time.time()) - 600)),
        bearer(token(exp=None)),
        bearer(token(sub=None)),
        bearer(token(sub='')),
        # Algorithm confusion: an HS256 token signed with the public key text must not pass.
        bearer(hs256_with_public_key({'sub': '1001', 'exp': int(time.time()) + 600})),
    ],
)
async def test_requests_without_a_valid_user_token_are_rejected(headers):
    adapter = build_adapter()
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())
    client = client_for(adapter)
    for method, path in (('GET', 'session'), ('POST', 'messages'), ('GET', 'messages'), ('POST', 'reset')):
        response = await client.open(f'/bots/{BOT_UUID}/{path}', method=method, headers=headers, json={'text': 'hi'})
        assert response.status_code == 401
        assert (await response.get_json())['code'] == 'unauthorized'
    adapter.listeners[platform_events.EBAEvent].assert_not_awaited()


@pytest.mark.asyncio
async def test_issuer_audience_and_claim_names_follow_the_configuration():
    adapter = build_adapter(jwt_issuer='mes', jwt_audience='asbot', user_id_claim='uid', user_name_claim='nick')
    client = client_for(adapter)
    accepted = token(iss='mes', aud=['asbot', 'other'], uid=42, nick='李四')
    response = await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(accepted))
    assert (await response.get_json())['data']['user'] == {'id': '42', 'name': '李四'}
    for rejected in (
        token(iss='other', aud='asbot', uid=42),
        token(iss='mes', aud='other', uid=42),
        token(uid=42),
        token(iss='mes', aud='asbot'),
    ):
        response = await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(rejected))
        assert response.status_code == 401


@pytest.mark.asyncio
async def test_user_name_falls_back_to_the_user_id():
    response = await client_for(build_adapter()).get(f'/bots/{BOT_UUID}/session', headers=bearer(token(name=None)))
    assert (await response.get_json())['data']['user'] == {'id': '1001', 'name': '1001'}


@pytest.mark.asyncio
async def test_unknown_routes_are_not_found():
    client = client_for(build_adapter())
    for method, path in (('GET', 'unknown'), ('POST', 'session'), ('GET', 'reset')):
        response = await client.open(f'/bots/{BOT_UUID}/{path}', method=method, headers=bearer())
        assert response.status_code == 404


# -- sending a message ----------------------------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'body,status',
    [
        (b'not json', 400),
        (b'[]', 400),
        (b'{}', 400),
        (b'{"text": "   "}', 400),
        (b'{"text": 5}', 400),
        (json.dumps({'text': 'x' * 8001}).encode(), 413),
        (json.dumps({'text': 'x', 'pad': 'y' * 70000}).encode(), 413),
    ],
    ids=['not-json', 'array', 'no-text', 'blank-text', 'non-string-text', 'long-text', 'large-body'],
)
async def test_invalid_messages_are_rejected_before_dispatch(body, status):
    adapter = build_adapter()
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())
    response = await client_for(adapter).post(f'/bots/{BOT_UUID}/messages', headers=bearer(), data=body)
    assert response.status_code == status
    adapter.listeners[platform_events.EBAEvent].assert_not_awaited()


@pytest.mark.asyncio
@pytest.mark.parametrize('text', ['', 'Describe the image'])
async def test_image_reaches_runner_as_attachment(text):
    buffer = io.BytesIO()
    PILImage.new('RGB', (3, 2), 'blue').save(buffer, format='PNG')
    data = 'data:image/png;base64,' + base64.b64encode(buffer.getvalue()).decode()
    adapter = build_adapter()
    save_media = AsyncMock(return_value=('a' * 32, f'media_cache/{"a" * 32}.png', 3))
    adapter.runtime.ap.storage_mgr = SimpleNamespace(media_cache=SimpleNamespace(save_media=save_media))
    scopes = []
    adapter.runtime.ap.persistence_mgr = SimpleNamespace(
        tenant_scope=lambda workspace: scopes.append(workspace) or contextlib.nullcontext()
    )
    received = []
    adapter.register_listener(platform_events.EBAEvent, agent_listener('ok', received=received))
    response = await client_for(adapter).post(
        f'/bots/{BOT_UUID}/messages', headers=bearer(), json={'text': text, 'image': data}
    )
    assert response.status_code == 200
    await response.get_data()
    save_media.assert_awaited_once_with(buffer.getvalue(), 'image/png')
    assert scopes == [WORKSPACE]
    image = received[0].message_chain[-1]
    assert isinstance(image, platform_message.Image)
    assert image.image_id == f'{"a" * 32}.png'
    assert await image.get_bytes() == (buffer.getvalue(), 'image/png')
    agent_input = RuntimeBot._build_agent_input(received[0])
    assert [attachment.id for attachment in agent_input.attachments] == [f'{"a" * 32}.png']
    assert 'att-1' in agent_input.text
    assert text in agent_input.text


@pytest.mark.asyncio
@pytest.mark.parametrize('image', ['https://example.invalid/image.png', 'data:image/png;base64,YWJj', {}])
async def test_invalid_image_is_not_dispatched(image):
    adapter = build_adapter()
    listener = AsyncMock()
    adapter.register_listener(platform_events.EBAEvent, listener)
    response = await client_for(adapter).post(
        f'/bots/{BOT_UUID}/messages', headers=bearer(), json={'text': 'Hi', 'image': image}
    )
    assert response.status_code == 422
    listener.assert_not_awaited()


@pytest.mark.asyncio
async def test_escaped_image_is_not_counted_as_text():
    # PHP and .NET encoders escape '/' in base64 by default; the body grows but the image does not.
    image = 'data:image/png;base64,' + '/' * 3_000_000
    body = json.dumps({'text': 'Hi', 'image': image}).replace('/', '\\/').encode()
    adapter = build_adapter()
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())
    response = await client_for(adapter).post(f'/bots/{BOT_UUID}/messages', headers=bearer(), data=body)
    assert response.status_code == 422


@pytest.mark.asyncio
async def test_message_is_rejected_until_the_bot_listens():
    response = await client_for(build_adapter()).post(
        f'/bots/{BOT_UUID}/messages', headers=bearer(), json={'text': 'hi'}
    )
    assert response.status_code == 503


@pytest.mark.asyncio
async def test_agent_reply_is_streamed_and_the_turn_ends_with_the_run():
    adapter = build_adapter()
    received: list = []
    adapter.register_listener(
        platform_events.EBAEvent, agent_listener('正在', '正在查询', '正在查询工单 MO-1', received=received)
    )

    async with ReplyStream(client_for(adapter), text='查一下工单 MO-1') as stream:
        events = await stream.events_until_end()

    assert events[0][0] == 'accepted'
    assert events[-1] == ('done', {})
    replies = [data for name, data in events if name == 'reply']
    assert replies[-1]['text'] == '正在查询工单 MO-1' and replies[-1]['final'] is True
    assert len({reply['reply_id'] for reply in replies}) == 1
    assert all(not reply['final'] for reply in replies[:-1])
    assert all('正在查询工单 MO-1'.startswith(reply['text']) for reply in replies)

    event = received[0]
    assert isinstance(event, platform_events.MessageReceivedEvent)
    assert event.adapter_name == 'bizsystem'
    assert event.chat_type == platform_entities.ChatType.PRIVATE
    assert (event.chat_id, event.sender.id, event.sender.nickname) == ('1001', '1001', '张三')
    assert event.message_id == events[0][1]['message_id']
    assert [type(part) for part in event.message_chain] == [platform_message.Source, platform_message.Plain]
    assert event.message_chain[1].text == '查一下工单 MO-1'
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_user_token_stays_on_the_host_side_of_the_event():
    adapter = build_adapter()
    received: list = []
    adapter.register_listener(platform_events.EBAEvent, agent_listener('ok', received=received))
    user_token = token()

    async with ReplyStream(client_for(adapter), headers=bearer(user_token)) as stream:
        await stream.events_until_end()

    event = received[0]
    legacy = event.to_legacy_event()
    # The one way out: Core hands it to the MCP servers an administrator marked for it.
    assert adapter.get_caller_identity(legacy) == {'user_id': '1001', 'user_name': '张三', 'token': user_token}
    # A retried run gets an event Core rebuilt without the original request: nobody to name.
    assert adapter.get_caller_identity(legacy.model_copy(update={'source_platform_object': None})) is None
    # Core excludes the native object where it serializes events; the token must stay out even where a dump does not.
    dumps = (
        event.model_dump(mode='json'),
        legacy.model_dump(),
        legacy.model_dump(mode='json'),
        repr(event),
        repr(legacy),
    )
    for dumped in dumps:
        assert user_token not in json.dumps(dumped, default=str)


@pytest.mark.asyncio
async def test_plain_reply_message_is_one_final_reply():
    adapter = build_adapter()

    async def listener(event, adapter):
        chain = platform_message.MessageChain([platform_message.Plain(text='第一条')])
        result = await adapter.reply_message(event.to_legacy_event(), chain)
        assert result.message_id
        await adapter.reply_message(
            event.to_legacy_event(), platform_message.MessageChain([platform_message.Plain(text='第二条')])
        )

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        events = await stream.events_until_end()

    replies = [data for name, data in events if name == 'reply']
    assert [(reply['text'], reply['final']) for reply in replies] == [('第一条', True), ('第二条', True)]
    assert replies[0]['reply_id'] != replies[1]['reply_id']


@pytest.mark.asyncio
async def test_non_text_replies_are_refused_explicitly():
    adapter = build_adapter()
    errors: list = []

    async def listener(event, adapter):
        chain = platform_message.MessageChain(
            [platform_message.Plain(text='见图'), platform_message.Image(url='https://example.test/a.png')]
        )
        try:
            await adapter.reply_message(event.to_legacy_event(), chain)
        except NotSupportedError as exc:
            errors.append(exc)

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        events = await stream.events_until_end()

    assert [name for name, _ in events] == ['accepted', 'done']
    assert errors and errors[0].api_name == 'reply_message:Image'


@pytest.mark.asyncio
async def test_listener_failure_ends_the_turn_with_an_error():
    adapter = build_adapter()

    async def listener(event, adapter):
        raise RuntimeError('route exploded')

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        events = await stream.events_until_end()

    assert events[-1][0] == 'error'
    assert events[-1][1]['code'] == 'internal'
    assert 'route exploded' not in json.dumps(events)
    assert adapter.channels == {}


# -- queued Pipeline lane -------------------------------------------------------


@pytest.mark.asyncio
async def test_queued_pipeline_turn_waits_for_the_lane(monkeypatch):
    monkeypatch.setattr(turns, 'KEEPALIVE_SECONDS', 0.02)
    adapter = build_adapter(target_type='pipeline')
    received: list = []

    async def queueing_listener(event, adapter):
        received.append(event)

    adapter.register_listener(platform_events.EBAEvent, queueing_listener)
    async with ReplyStream(client_for(adapter)) as stream:
        assert (await stream.event())[0] == 'accepted'
        # The listener only queued the message; the lane has not started.
        await stream.assert_open()
        source = received[0].to_legacy_event()
        async with processing_indicator(adapter, 'person', '1001'):
            chunk = SimpleNamespace(resp_message_id='resp-1', tool_calls=None)
            chain = platform_message.MessageChain([platform_message.Plain(text='库存 120')])
            await adapter.create_message_card('resp-1', source)
            await adapter.reply_message_chunk(source, chunk, chain, is_final=True)
            assert await stream.event() == ('reply', {'reply_id': 'resp-1', 'text': '库存 120', 'final': True})
            await stream.assert_open()
        assert await stream.event() == ('done', {})


@pytest.mark.asyncio
async def test_a_queued_turn_outlives_the_lane_of_an_earlier_message(monkeypatch):
    monkeypatch.setattr(turns, 'KEEPALIVE_SECONDS', 0.02)
    adapter = build_adapter(target_type='pipeline')
    received: list = []

    async def queueing_listener(event, adapter):
        received.append(event)

    adapter.register_listener(platform_events.EBAEvent, queueing_listener)
    client = client_for(adapter)
    async with ReplyStream(client, text='查工单 MO-1') as first:
        assert (await first.event())[0] == 'accepted'
        async with ReplyStream(client, text='再查 MO-2') as second:
            assert (await second.event())[0] == 'accepted'
            assert await first.event() == ('done', {})
            while len(received) < 2:
                await asyncio.sleep(0)

            # The lane of the first message runs while the second message is still queued.
            async with processing_indicator(adapter, 'person', '1001'):
                await stream_reply(adapter, received[0], 'MO-1 已完工')
            assert (await second.event())[1]['text'] == 'MO-1 已完工'
            # Its own lane has not started, so the second response stays open.
            await second.assert_open()

            async with processing_indicator(adapter, 'person', '1001'):
                await stream_reply(adapter, received[1], 'MO-2 生产中')
            events = await second.events_until_end()

    assert [(name, data.get('text')) for name, data in events] == [('reply', 'MO-2 生产中'), ('done', None)]
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_a_queued_message_is_still_awaited_after_a_direct_answer_to_a_later_one(monkeypatch):
    monkeypatch.setattr(turns, 'KEEPALIVE_SECONDS', 0.02)
    adapter = build_adapter(target_type='pipeline')
    queued: list = []

    async def listener(event, adapter):
        if not queued:
            # Routed to a Pipeline: only queued here.
            queued.append(event)
            return
        # Routed to an Agent: answered inside the listener call.
        async with processing_indicator(adapter, 'person', '1001'):
            await stream_reply(adapter, event, 'Agent 的回答')

    adapter.register_listener(platform_events.EBAEvent, listener)
    client = client_for(adapter)
    async with ReplyStream(client, text='给流水线') as first:
        assert (await first.event())[0] == 'accepted'
        adapter.runtime.route = {'target_type': 'agent'}
        async with ReplyStream(client, text='给 Agent') as second:
            assert (await second.event())[0] == 'accepted'
            assert await first.event() == ('done', {})
            assert (await second.event())[1]['text'] == 'Agent 的回答'
            # The Agent run is over, but the first message has not had its lane yet.
            await second.assert_open()

            async with processing_indicator(adapter, 'person', '1001'):
                await stream_reply(adapter, queued[0], '流水线的回答')
            events = await second.events_until_end()

    assert [(name, data.get('text')) for name, data in events] == [('reply', '流水线的回答'), ('done', None)]
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_queued_turn_ends_when_the_lane_never_starts(monkeypatch):
    monkeypatch.setattr(turns, 'KEEPALIVE_SECONDS', 0.02)
    monkeypatch.setattr(turns, 'QUEUED_START_TIMEOUT_SECONDS', 0.1)
    adapter = build_adapter(target_type='pipeline')
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())

    async with ReplyStream(client_for(adapter)) as stream:
        events = await stream.events_until_end()

    assert [name for name, _ in events] == ['accepted', 'done']
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_a_user_who_left_before_a_lane_that_never_starts_is_forgotten(monkeypatch):
    monkeypatch.setattr(turns, 'QUEUED_START_TIMEOUT_SECONDS', 0.1)
    adapter = build_adapter(target_type='pipeline')
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())

    async with ReplyStream(client_for(adapter)) as stream:
        assert (await stream.event())[0] == 'accepted'
        await stream.leave()
    await asyncio.gather(*adapter.listener_tasks)

    # Kept while the lane may still start, then dropped.
    assert list(adapter.channels) == ['1001']
    await asyncio.sleep(0.2)
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_tool_call_chunk_does_not_finish_the_reply():
    adapter = build_adapter(target_type='pipeline')
    received: list = []

    async def queueing_listener(event, adapter):
        received.append(event)

    adapter.register_listener(platform_events.EBAEvent, queueing_listener)
    async with ReplyStream(client_for(adapter)) as stream:
        await stream.event()
        while not received:
            await asyncio.sleep(0)
        source = received[0].to_legacy_event()
        chain = platform_message.MessageChain([platform_message.Plain(text='查询中')])
        async with processing_indicator(adapter, 'person', '1001'):
            await adapter.reply_message_chunk(
                source, {'resp_message_id': 'resp-1', 'tool_calls': [{'id': 'call-1'}]}, chain, is_final=True
            )
            assert (await stream.event())[1]['final'] is False


# -- turn lifecycle -------------------------------------------------------------


@pytest.mark.asyncio
async def test_silent_turn_times_out(monkeypatch):
    monkeypatch.setattr(turns, 'KEEPALIVE_SECONDS', 0.02)
    monkeypatch.setattr(turns, 'TURN_IDLE_TIMEOUT_SECONDS', 0.1)
    adapter = build_adapter()
    release = asyncio.Event()

    async def stuck_listener(event, adapter):
        await release.wait()

    adapter.register_listener(platform_events.EBAEvent, stuck_listener)
    async with ReplyStream(client_for(adapter)) as stream:
        events = await stream.events_until_end()
    release.set()

    assert events[-1][0] == 'error'
    assert events[-1][1]['code'] == 'timeout'


@pytest.mark.asyncio
async def test_a_new_message_takes_over_the_replies_of_a_running_turn():
    adapter = build_adapter()
    first_event: list = []
    answered = asyncio.Event()

    async def listener(event, adapter):
        if first_event:
            # The second message steers the running turn and returns at once.
            return
        first_event.append(event)
        async with processing_indicator(adapter, 'person', '1001'):
            await adapter.send_message(
                'person', '1001', platform_message.MessageChain([platform_message.Plain(text='要生成领料单吗？')])
            )
            await answered.wait()
            await stream_reply(adapter, event, '已生成草稿')

    adapter.register_listener(platform_events.EBAEvent, listener)
    client = client_for(adapter)
    async with ReplyStream(client, text='生成领料单') as first:
        assert (await first.event())[0] == 'accepted'
        question = await first.event()
        assert question[0] == 'reply' and question[1]['text'] == '要生成领料单吗？' and question[1]['final']
        await first.assert_open()

        async with ReplyStream(client, text='是') as second:
            assert (await second.event())[0] == 'accepted'
            assert await first.event() == ('done', {})
            # The run is still working for this user, so the second response stays open.
            await second.assert_open()
            answered.set()
            events = await second.events_until_end()

    assert [(name, data.get('text')) for name, data in events] == [('reply', '已生成草稿'), ('done', None)]
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_send_message_needs_an_open_reply_stream():
    adapter = build_adapter()
    chain = platform_message.MessageChain([platform_message.Plain(text='提醒')])
    with pytest.raises(NotSupportedError, match='no open reply stream'):
        await adapter.send_message('person', '1001', chain)
    with pytest.raises(NotSupportedError, match='send_message:group'):
        await adapter.send_message('group', 'g1', chain)


@pytest.mark.asyncio
async def test_run_goes_on_after_the_client_left():
    adapter = build_adapter()
    left = asyncio.Event()
    outcome: list = []

    async def listener(event, adapter):
        async with processing_indicator(adapter, 'person', '1001'):
            await left.wait()
            # Core records the reply of a run that completes; the user reads it from the history.
            await stream_reply(adapter, event, '迟到', '迟到的回复')
            result = await adapter.reply_message(
                event.to_legacy_event(), platform_message.MessageChain([platform_message.Plain(text='第二条')])
            )
            outcome.append(result.message_id)
            with pytest.raises(NotSupportedError, match='no open reply stream'):
                await adapter.send_message(
                    'person', '1001', platform_message.MessageChain([platform_message.Plain(text='提醒')])
                )

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        assert (await stream.event())[0] == 'accepted'
        await stream.leave()
    left.set()
    await asyncio.gather(*adapter.listener_tasks)

    assert outcome
    assert adapter.channels == {}


@pytest.mark.asyncio
async def test_kill_stops_listeners_and_open_turns():
    adapter = build_adapter()
    started = asyncio.Event()

    async def listener(event, adapter):
        started.set()
        await asyncio.Event().wait()

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        assert (await stream.event())[0] == 'accepted'
        await started.wait()
        assert await adapter.kill() is True
        assert await stream.event() == ('done', {})
    assert adapter.listener_tasks == set()


# -- history and reset ----------------------------------------------------------


class Persistence:
    """The persistence manager surface the conversation store and the reset service use."""

    def __init__(self, engine):
        self.engine = engine

    def get_db_engine(self):
        return self.engine

    @contextlib.asynccontextmanager
    async def tenant_write_uow(self, workspace, *, operation=None):
        async with self.engine.begin() as conn:
            self.conn = conn
            yield

    async def execute_async(self, statement):
        return await self.conn.execute(statement)


@pytest.fixture
async def stored(tmp_path):
    """An adapter that reads and resets conversations in Core's real stores (SQLite)."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "chat.db"}')
    now = datetime.datetime.utcnow()
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        # Core opens the monitoring session with the user's first message.
        await conn.execute(
            sa.insert(MonitoringSession).values(
                workspace_uuid=WORKSPACE,
                bot_id=BOT_UUID,
                session_id='person_1001',
                bot_name='车间助手',
                pipeline_id='agent-uuid',
                pipeline_name='agent',
                start_time=now,
                last_activity=now,
            )
        )
    adapter = build_adapter()
    persistence = Persistence(engine)
    adapter.runtime.ap = SimpleNamespace(
        persistence_mgr=persistence,
        monitoring_service=MonitoringService(SimpleNamespace(persistence_mgr=persistence)),
        bot_service=adapter.runtime.ap.bot_service,
    )
    yield adapter, TranscriptStore(engine), engine
    await engine.dispose()


async def record(
    store,
    role,
    content,
    *,
    user='1001',
    bot=BOT_UUID,
    workspace=WORKSPACE,
    attachment_refs=None,
    run_id=None,
    **message,
):
    """Write one record the way a run does: a text preview plus the whole provider message."""
    return await store.append_transcript(
        None,
        'event',
        f'person_{user}',
        role,
        bot_id=bot,
        workspace_id=workspace,
        content=content if isinstance(content, str) else None,
        content_json={'role': role, 'content': content, **message},
        attachment_refs=attachment_refs,
        run_id=run_id,
        # The run journal names the run of an assistant record in its metadata.
        metadata={'run_id': run_id} if run_id else None,
    )


async def history(adapter, query: str = '', headers: dict | None = None) -> list[dict]:
    response = await client_for(adapter).get(f'/bots/{BOT_UUID}/messages{query}', headers=headers or bearer())
    assert response.status_code == 200
    return (await response.get_json())['data']['messages']


@pytest.mark.asyncio
async def test_history_is_the_token_users_conversation_oldest_first(stored):
    adapter, store, _ = stored
    question = await record(store, 'user', [{'type': 'text', 'text': '查库存'}])
    await record(store, 'assistant', '', tool_calls=[{'id': 'call-1', 'type': 'function'}])
    await record(store, 'tool', '{"qty": 120}', tool_call_id='call-1')
    # Longer than the 4000 character preview the store keeps in ``content``.
    answer = await record(store, 'assistant', '库存 120。' + '明细' * 3000)
    await record(store, 'user', '别人的问题', user='1002')
    await record(store, 'user', '另一个机器人', bot='other-bot')
    await record(store, 'user', '另一个空间', workspace='other-workspace')

    messages = await history(adapter, '?limit=20')

    assert [(m['id'], m['role']) for m in messages] == [(question, 'user'), (answer, 'assistant')]
    assert messages[0]['text'] == '查库存'
    assert messages[1]['text'] == '库存 120。' + '明细' * 3000
    assert all(abs(m['time'] / 1000 - time.time()) < 60 for m in messages)
    assert [m['role'] for m in await history(adapter, '?limit=1')] == ['assistant']
    assert [m['text'] for m in await history(adapter, headers=bearer(token(sub='1002')))] == ['别人的问题']


@pytest.mark.asyncio
async def test_history_shows_the_image_a_user_sent(stored):
    adapter, store, _ = stored
    marker = {'type': 'text', 'text': '[attachment att-1: image]'}
    for content in ([{'type': 'text', 'text': '这是什么缺陷'}, marker], [marker]):
        await record(
            store, 'user', content, attachment_refs=[{'ref': 'att-1', 'type': 'image', 'id': 'f' * 32 + '.png'}]
        )
    messages = await history(adapter)
    assert [(m['text'], m['image']) for m in messages] == [
        ('这是什么缺陷', '/api/v1/files/media/' + 'f' * 32 + '.png'),
        ('', '/api/v1/files/media/' + 'f' * 32 + '.png'),
    ]


@pytest.mark.asyncio
async def test_history_shows_the_replies_a_run_sent(stored):
    adapter, store, engine = stored
    await record(store, 'user', '生成 IQC 检验单')
    # The last message of an Agent run that replied through event_reply only sums up the run for the model.
    summary = await record(store, 'assistant', '已回复张三：检验单 IQC-1', run_id='agent-run')
    await record(store, 'user', '颜色呢')
    # A run with no explicit reply sent its last message.
    await record(store, 'assistant', '浅灰色', run_id='quiet-run')
    await record(store, 'user', '设备状态')
    # A Pipeline sends its last message after the replies the run made.
    await record(store, 'assistant', '设备正常。', run_id='pipeline-run')

    def tool_event(run_id, sequence, kind, call_id, **data):
        return {
            'run_id': run_id,
            'sequence': sequence,
            'type': f'tool.call.{kind}',
            'data_json': json.dumps({'tool_call_id': call_id, 'tool_name': 'event_reply', **data}),
        }

    def run(run_id, processor_type):
        return {
            'run_id': run_id,
            'event_id': run_id,
            'agent_id': 'processor',
            'binding_id': 'binding',
            'runner_id': 'runner',
            'workspace_id': WORKSPACE,
            'bot_id': BOT_UUID,
            'conversation_id': 'person_1001',
            'status': 'completed',
            'authorization_json': json.dumps({'processor_type': processor_type}),
        }

    chain = [{'type': 'Plain', 'text': '表单：'}, {'type': 'Plain', 'text': 'http://mes/iqc/1'}]
    async with engine.begin() as conn:
        await conn.execute(sa.insert(AgentRun), [run('agent-run', 'agent'), run('pipeline-run', 'pipeline')])
        await conn.execute(
            sa.insert(AgentRunEvent),
            [
                # The replies come after the first page of the run's events.
                *(
                    {'run_id': 'agent-run', 'sequence': n, 'type': 'message.delta', 'data_json': '{}'}
                    for n in range(1, 101)
                ),
                tool_event('agent-run', 101, 'started', 'call-1', parameters={'text': '检验单 IQC-1 已生成。'}),
                # The message policy changed the text the user was sent.
                tool_event('agent-run', 102, 'completed', 'call-1', result={'text': '检验单 IQC-1 已生成。[MES]'}),
                tool_event('agent-run', 103, 'started', 'call-2', parameters={'text': '没有送达'}),
                tool_event('agent-run', 104, 'completed', 'call-2', error='delivery failed'),
                # A Runner that replies with a message chain.
                tool_event('agent-run', 105, 'started', 'call-3', parameters={'message': chain, 'quote_origin': False}),
                tool_event('agent-run', 106, 'completed', 'call-3', result={'message_id': 'out_1'}),
                tool_event('pipeline-run', 1, 'started', 'call-4', parameters={'text': '正在查询设备'}),
                tool_event('pipeline-run', 2, 'completed', 'call-4', result={'text': '正在查询设备'}),
            ],
        )

    messages = await history(adapter)
    assert [(m['role'], m['text']) for m in messages] == [
        ('user', '生成 IQC 检验单'),
        ('assistant', '检验单 IQC-1 已生成。[MES]'),
        ('assistant', '表单：http://mes/iqc/1'),
        ('user', '颜色呢'),
        ('assistant', '浅灰色'),
        ('user', '设备状态'),
        ('assistant', '正在查询设备'),
        ('assistant', '设备正常。'),
    ]
    assert [m['id'] for m in messages[1:3]] == [f'{summary}-0', f'{summary}-1']
    # Two records make three entries here; the newest two are returned.
    assert [m['text'] for m in await history(adapter, '?limit=2')] == ['正在查询设备', '设备正常。']


@pytest.mark.asyncio
@pytest.mark.parametrize('limit', ['0', '101', 'abc'])
async def test_history_limit_is_validated(limit):
    response = await client_for(build_adapter()).get(f'/bots/{BOT_UUID}/messages?limit={limit}', headers=bearer())
    assert response.status_code == 400


@pytest.mark.parametrize(
    'item,text',
    [
        ({'content_json': {'role': 'assistant', 'content': 'whole'}, 'content': 'cut...'}, 'whole'),
        (
            {'content_json': {'content': [{'type': 'text', 'text': 'a'}, {'type': 'image_url'}, {'type': 'text'}]}},
            'a',
        ),
        (
            {
                'content_json': {
                    'content': [{'type': 'text', 'text': 'a'}, {'type': 'text', 'text': '[attachment att-1: image]'}]
                }
            },
            'a',
        ),
        ({'content_json': None, 'content': 'preview'}, 'preview'),
        ({'content_json': {'content': None}, 'content': None}, ''),
    ],
    ids=['whole-message', 'text-parts', 'attachment-marker', 'preview-only', 'no-text'],
)
def test_transcript_text(item, text):
    assert transcript_text(item) == text


@pytest.mark.asyncio
async def test_reset_starts_a_new_conversation_for_the_token_user(stored):
    adapter, store, engine = stored
    client = client_for(adapter)
    await record(store, 'user', '旧问题')
    await record(store, 'user', '别人的问题', user='1002')

    response = await client.post(f'/bots/{BOT_UUID}/reset', headers=bearer())
    assert (await response.get_json())['data'] == {'reset': True}
    assert await history(adapter) == []
    assert len(await history(adapter, headers=bearer(token(sub='1002')))) == 1

    await record(store, 'user', '新问题')
    assert [m['text'] for m in await history(adapter)] == ['新问题']

    # A user who never wrote to this bot has nothing to reset.
    response = await client.post(f'/bots/{BOT_UUID}/reset', headers=bearer(token(sub='3003')))
    assert (await response.get_json())['data'] == {'reset': False}

    async with engine.begin() as conn:
        await conn.execute(
            sa.insert(AgentRun).values(
                run_id='run',
                event_id='event',
                agent_id='agent-uuid',
                binding_id='binding',
                runner_id='runner',
                workspace_id=WORKSPACE,
                bot_id=BOT_UUID,
                conversation_id='person_1001',
                status='running',
            )
        )
    response = await client.post(f'/bots/{BOT_UUID}/reset', headers=bearer())
    assert response.status_code == 409
    assert (await response.get_json())['code'] == 'busy'
    assert [m['text'] for m in await history(adapter)] == ['新问题']


# -- employees and assigned bots -----------------------------------------------

QUALITY_BOT = 'quality-bot-uuid'
_, FOREIGN_PUBLIC_KEY = _pem_pair(rsa.generate_private_key(public_exponent=65537, key_size=2048))


class CorePersistence(PersistenceManager):
    """Core's persistence manager on a test SQLite database."""

    def __init__(self, engine):
        super().__init__(SimpleNamespace())
        self.db = SimpleNamespace(get_engine=lambda: engine)


def bot_row(uuid_: str, name: str, *, adapter: str = 'bizsystem', enable: bool = True, **config) -> dict:
    return {
        'uuid': uuid_,
        'workspace_uuid': WORKSPACE,
        'name': name,
        'description': f'{name}的说明',
        'adapter': adapter,
        'adapter_config': {'jwt_public_key': PUBLIC_KEY, **config},
        'enable': enable,
    }


@pytest.fixture
async def employees(tmp_path):
    """An assigned-only adapter whose employee registry and bot list are Core's BotService (SQLite)."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "employees.db"}')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            sa.insert(Workspace).values(
                uuid=WORKSPACE, instance_uuid='instance', name='Workspace', slug='workspace', source='cloud_projection'
            )
        )
        await conn.execute(
            sa.insert(Bot),
            [
                bot_row(BOT_UUID, '车间助手', employee_access='assigned'),
                bot_row(QUALITY_BOT, '质检助手'),
                # Trusts another business system: the user's token does not open it.
                bot_row('foreign-bot', '外部助手', jwt_public_key=FOREIGN_PUBLIC_KEY),
                bot_row('disabled-bot', '停用助手', enable=False),
                bot_row('web-bot', '网页助手', adapter='websocket'),
            ],
        )
    ap = SimpleNamespace(persistence_mgr=CorePersistence(engine))
    service = ap.bot_service = BotService(ap)
    ap.bizsystem_assistant_service = BizSystemAssistantService(ap)
    adapter = build_adapter(employee_access='assigned')
    adapter.runtime.ap = ap
    yield adapter, service
    await engine.dispose()


async def grant_through_role(persistence, user_id: str, bot_uuid: str, name: str = '车间组') -> int:
    """Give an employee a new role that grants the bot, as the admin's role settings do."""
    role_id = (
        await persistence.execute_async(
            sa.insert(BizSystemRole).values(workspace_uuid=WORKSPACE, name=name).returning(BizSystemRole.id)
        )
    ).scalar_one()
    await persistence.execute_async(
        sa.insert(BizSystemRoleBot).values(workspace_uuid=WORKSPACE, role_id=role_id, bot_uuid=bot_uuid)
    )
    await persistence.execute_async(
        sa.insert(BizSystemEmployeeRole).values(workspace_uuid=WORKSPACE, user_id=user_id, role_id=role_id)
    )
    return role_id


async def available_bots(adapter, headers: dict | None = None) -> list[str]:
    response = await client_for(adapter).get(f'/bots/{BOT_UUID}/available-bots', headers=headers or bearer())
    assert response.status_code == 200
    return [bot['uuid'] for bot in (await response.get_json())['data']['bots']]


@pytest.mark.asyncio
async def test_every_signed_in_user_is_registered_as_an_employee(employees):
    adapter, service = employees
    client = client_for(adapter)
    await client.get(f'/bots/{BOT_UUID}/session', headers=bearer())
    await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(token(name='张三丰')))
    await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(token(sub='1002', name='李四')))

    listed = await service.get_bot_employees(WORKSPACE, BOT_UUID)
    # The latest visit names the user and comes first; a registered employee holds no role.
    assert [(e['user_id'], e['user_name'], e['assigned'], e['roles']) for e in listed['employees']] == [
        ('1002', '李四', False, []),
        ('1001', '张三丰', False, []),
    ]
    assert listed['employees'][1]['first_seen_at'] <= listed['employees'][1]['last_seen_at']
    assert listed['roles'] == []


@pytest.mark.asyncio
async def test_an_assigned_only_bot_answers_the_employees_a_role_grants_it(employees):
    adapter, service = employees
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())
    client = client_for(adapter)
    for method, path in (('GET', 'session'), ('POST', 'messages'), ('GET', 'messages'), ('POST', 'reset')):
        response = await client.open(f'/bots/{BOT_UUID}/{path}', method=method, headers=bearer(), json={'text': 'hi'})
        assert response.status_code == 403
        assert (await response.get_json())['code'] == 'not_assigned'
    adapter.listeners[platform_events.EBAEvent].assert_not_awaited()

    persistence = service.ap.persistence_mgr
    first = await grant_through_role(persistence, '1001', BOT_UUID)
    # A second role granting the same bot lists the bot once and both roles.
    second = await grant_through_role(persistence, '1001', BOT_UUID, name='班组长')
    assert (await client.get(f'/bots/{BOT_UUID}/session', headers=bearer())).status_code == 200
    listed = await service.get_bot_employees(WORKSPACE, BOT_UUID)
    assert [(e['assigned'], e['roles']) for e in listed['employees']] == [
        (True, [{'id': second, 'name': '班组长'}, {'id': first, 'name': '车间组'}])
    ]
    assert listed['roles'] == [
        {'id': second, 'name': '班组长', 'members': 1},
        {'id': first, 'name': '车间组', 'members': 1},
    ]
    # Another employee stays out.
    response = await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(token(sub='1002')))
    assert response.status_code == 403

    await persistence.execute_async(sa.delete(BizSystemEmployeeRole).where(BizSystemEmployeeRole.user_id == '1001'))
    assert (await client.get(f'/bots/{BOT_UUID}/session', headers=bearer())).status_code == 403


@pytest.mark.asyncio
async def test_available_bots_are_the_ones_the_token_opens_for_this_user(employees):
    adapter, service = employees
    # Listing works before any grant, so a host page can tell the user what to open.
    assert await available_bots(adapter) == [QUALITY_BOT]
    await grant_through_role(service.ap.persistence_mgr, '1001', BOT_UUID)
    assert sorted(await available_bots(adapter)) == sorted([BOT_UUID, QUALITY_BOT])
    assert await available_bots(adapter, bearer(token(sub='1002'))) == [QUALITY_BOT]

    response = await client_for(adapter).get(
        f'/bots/{BOT_UUID}/available-bots', headers=bearer(token(OTHER_PRIVATE_KEY))
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_only_business_system_bots_list_their_employees(employees):
    _, service = employees
    with pytest.raises(ApplicationAPIException) as raised:
        await service.get_bot_employees(WORKSPACE, 'web-bot')
    assert raised.value.error.status_code == 400
    with pytest.raises(WorkspaceNotFoundError):
        await service.get_bot_employees(WORKSPACE, 'missing-bot')


# -- Core contracts the adapter relies on ---------------------------------------


@pytest.mark.asyncio
@pytest.mark.parametrize('target_type,queued', [('pipeline', True), ('agent', False)])
async def test_route_diagnosis_tells_a_queued_pipeline_from_an_agent(target_type, queued):
    adapter = build_adapter()
    bot = object.__new__(RuntimeBot)
    bot.adapter = adapter
    bot.bot_entity = SimpleNamespace(
        uuid=BOT_UUID,
        name='车间助手',
        event_bindings=[
            {'id': 'r1', 'event_pattern': 'message.received', 'target_type': target_type, 'target_uuid': 'target'}
        ],
    )
    bot.ap = adapter.runtime.ap
    bot.execution_context = adapter.runtime.execution_context
    adapter.bind_runtime(bot)
    opened: list = []

    async def listener(event, adapter):
        opened.append(bool(adapter.channels['1001'].awaiting_lane))

    adapter.register_listener(platform_events.EBAEvent, listener)
    async with ReplyStream(client_for(adapter)) as stream:
        assert (await stream.event())[0] == 'accepted'
        if queued:
            await stream.assert_open()
            async with processing_indicator(adapter, 'person', '1001'):
                pass
        assert await stream.event() == ('done', {})

    assert opened == [queued]


# -- personal assistants -------------------------------------------------------

LOCAL_AGENT = 'plugin:langbot-team/LocalAgent/default'
HOST_CONFIG = {'jwt_public_key': PUBLIC_KEY, 'personal_assistant': True, 'assistant_monthly_tokens': 100}
# Pipeline stages validate the generation; the services only read the Workspace.
CONTEXT = ExecutionContext(instance_uuid='instance', workspace_uuid=WORKSPACE, placement_generation=1)


def test_personal_mcp_servers_reach_only_the_pipelines_bound_to_them():
    personal = SimpleNamespace(server_uuid='personal', server_name=f'{PERSONAL_MCP_SERVER_PREFIX}1-abcd1234')
    company = SimpleNamespace(server_uuid='company', server_name='ERP')
    # A Pipeline that uses every server never gets an employee's server.
    assert MCPLoader._visible(company, None)
    assert not MCPLoader._visible(personal, None)
    # An assistant's Pipeline is bound to its own servers only.
    assert MCPLoader._visible(personal, ['personal'])
    assert not MCPLoader._visible(company, ['personal'])


def test_personal_assistants_are_off_by_default_and_the_limit_is_not_a_secret():
    manifest = yaml.safe_load((SOURCE_ROOT / MANIFEST).read_text(encoding='utf-8'))
    fields = {field['name']: field for field in manifest['spec']['config']}
    assert fields['personal_assistant']['default'] is False
    assert fields['assistant_monthly_tokens']['default'] == 1_000_000
    # The bot list masks secret-looking keys; administrators must still see the limit.
    redacted = redact_secrets({'assistant_monthly_tokens': 100, 'token': 'wechat-token'})
    assert redacted['assistant_monthly_tokens'] == 100
    assert redacted['token'] != 'wechat-token'


def assistant_operations() -> SimpleNamespace:
    """A BizSystemAssistantService whose operations only record their calls."""
    names = (
        'overview',
        'save',
        'start_wechat_login',
        'wechat_login_status',
        'cancel_wechat_login',
        'unbind_wechat',
        'add_mcp_server',
        'delete_mcp_server',
    )
    return SimpleNamespace(**{name: AsyncMock(return_value=None) for name in names})


@pytest.mark.asyncio
async def test_assistant_routes_act_for_the_token_user_under_the_host_bot():
    adapter = build_adapter(personal_assistant=True)
    service = adapter.runtime.ap.bizsystem_assistant_service = assistant_operations()
    service.overview.return_value = {'enabled': True}
    client = client_for(adapter)

    response = await client.get(f'/bots/{BOT_UUID}/assistant', headers=bearer())
    assert response.status_code == 200
    assert (await response.get_json())['data'] == {'enabled': True}
    context, host_bot_uuid, host_config, user_id = service.overview.await_args.args
    # The assistant's bot and Pipeline are not the host bot, so the context is not bound to it.
    assert (context.workspace_uuid, context.bot_uuid) == (WORKSPACE, None)
    assert (host_bot_uuid, user_id, host_config['personal_assistant']) == (BOT_UUID, '1001', True)

    settings = {'model_uuid': 'model-1', 'system_prompt': '只回答生产问题', 'skills': ['weekly-report']}
    mcp = {'label': 'ERP', 'url': 'https://mcp.example.com/mcp'}
    for method, path, operation, body, extra in (
        ('POST', 'assistant', 'save', settings, ('张三', settings)),
        ('POST', 'assistant/wechat/login', 'start_wechat_login', None, ()),
        ('GET', 'assistant/wechat/login', 'wechat_login_status', None, ()),
        ('POST', 'assistant/wechat/cancel', 'cancel_wechat_login', None, ()),
        ('POST', 'assistant/wechat/unbind', 'unbind_wechat', None, ()),
        ('POST', 'assistant/mcp', 'add_mcp_server', mcp, (mcp,)),
        ('POST', 'assistant/mcp/delete', 'delete_mcp_server', {'id': 3}, (3,)),
    ):
        response = await client.open(f'/bots/{BOT_UUID}/{path}', method=method, headers=bearer(), json=body)
        assert response.status_code == 200, path
        assert (await response.get_json())['data'] == {}
        assert getattr(service, operation).await_args.args[1:] == (BOT_UUID, adapter.config, '1001', *extra)


@pytest.mark.asyncio
async def test_assistant_routes_reject_bad_input_and_report_service_refusals():
    adapter = build_adapter(personal_assistant=True)
    service = adapter.runtime.ap.bizsystem_assistant_service = assistant_operations()
    client = client_for(adapter)

    for path, body in (
        ('assistant', ['not', 'an', 'object']),
        ('assistant/mcp/delete', {'id': '3'}),
        ('assistant/mcp/delete', {'id': True}),
    ):
        response = await client.post(f'/bots/{BOT_UUID}/{path}', headers=bearer(), json=body)
        assert response.status_code == 400, body
    service.save.assert_not_awaited()
    service.delete_mcp_server.assert_not_awaited()

    service.add_mcp_server.side_effect = AssistantError(409, 'too_many', 'an assistant connects at most 10 MCP servers')
    response = await client.post(f'/bots/{BOT_UUID}/assistant/mcp', headers=bearer(), json={'label': 'ERP'})
    assert response.status_code == 409
    assert (await response.get_json())['code'] == 'too_many'


@pytest.fixture
async def assistant_db(tmp_path):
    """Core's persistence on SQLite with a host bot that enables personal assistants and one employee."""
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "assistants.db"}')
    async with engine.begin() as conn:
        await conn.run_sync(Base.metadata.create_all)
        await conn.execute(
            sa.insert(Workspace).values(
                uuid=WORKSPACE, instance_uuid='instance', name='Workspace', slug='workspace', source='cloud_projection'
            )
        )
        await conn.execute(sa.insert(Bot).values(**{**bot_row(BOT_UUID, '车间助手'), 'adapter_config': HOST_CONFIG}))
        await conn.execute(
            sa.insert(BizSystemEmployee).values(workspace_uuid=WORKSPACE, user_id='1001', user_name='张三')
        )
    ap = SimpleNamespace(persistence_mgr=CorePersistence(engine))
    ap.bot_service = BotService(ap)
    ap.bizsystem_assistant_service = BizSystemAssistantService(ap)
    yield ap
    await engine.dispose()


async def add_assistant(ap) -> None:
    """Employee 1001's assistant as a finished setup leaves it: its bot waits for a WeChat login."""
    await ap.persistence_mgr.execute_async(
        sa.insert(Bot).values(
            **bot_row('assistant-bot', '张三 (personal assistant)', adapter='openclaw-weixin', enable=False)
        )
    )
    await ap.persistence_mgr.execute_async(
        sa.insert(BizSystemAssistant).values(
            workspace_uuid=WORKSPACE,
            host_bot_uuid=BOT_UUID,
            user_id='1001',
            bot_uuid='assistant-bot',
            pipeline_uuid='assistant-pipeline',
        )
    )


async def set_host_config(ap, **config) -> None:
    await ap.persistence_mgr.execute_async(
        sa.update(Bot).where(Bot.uuid == BOT_UUID).values(adapter_config={**HOST_CONFIG, **config})
    )


def company_library(ap) -> None:
    ap.llm_model_service = SimpleNamespace(
        get_llm_models=AsyncMock(return_value=[{'uuid': 'model-1', 'name': 'Company model', 'api_keys': ['secret']}])
    )
    ap.skill_service = SimpleNamespace(
        list_skills=AsyncMock(return_value=[{'name': 'weekly-report', 'display_name': '周报', 'description': '写周报'}])
    )


@pytest.mark.asyncio
async def test_an_assistant_stops_at_its_monthly_token_limit(assistant_db):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    await add_assistant(ap)
    # An administrator's copy of an assistant's Pipeline keeps the stage but belongs to no one.
    assert await service.check_quota(CONTEXT, 'other-pipeline') is None
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') is None

    await service.record_usage(CONTEXT, 'assistant-bot', 60)
    # The host bot's own calls are the company's, not the assistant's.
    await service.record_usage(CONTEXT, BOT_UUID, 500)
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') is None
    await service.record_usage(CONTEXT, 'assistant-bot', 40)
    exhausted = {'reason': 'exhausted', 'limit': 100, 'used': 100}
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') == exhausted

    # The administrator's settings apply to the next message.
    await set_host_config(ap, assistant_monthly_tokens=0)
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') is None
    await set_host_config(ap, personal_assistant=False)
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') == {'reason': 'disabled'}


@pytest.mark.asyncio
async def test_tokens_of_earlier_months_do_not_count(assistant_db):
    ap = assistant_db
    await add_assistant(ap)
    assistant_id = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant.id))).scalar()
    await ap.persistence_mgr.execute_async(
        sa.insert(BizSystemAssistantUsage).values(
            workspace_uuid=WORKSPACE, assistant_id=assistant_id, month='2000-01', total_tokens=5000
        )
    )
    assert await ap.bizsystem_assistant_service.check_quota(CONTEXT, 'assistant-pipeline') is None


@pytest.mark.asyncio
async def test_the_quota_stage_tells_the_employee_why_the_assistant_stopped(assistant_db):
    ap = assistant_db
    await add_assistant(ap)
    stage = AssistantQuota(ap)
    event = platform_events.FriendMessage(
        sender=platform_entities.Friend(id='wxid_employee', nickname='张三', remark=None),
        message_chain=platform_message.MessageChain([platform_message.Plain(text='写周报')]),
        time=time.time(),
    )
    query = Query.model_construct(
        bot_uuid='assistant-bot', pipeline_uuid='assistant-pipeline', message_event=event, session=None
    )
    query._execution_context = CONTEXT
    result = await stage.process(query, 'RequireAssistantQuota')
    assert result.result_type == pipeline_entities.ResultType.CONTINUE

    await ap.bizsystem_assistant_service.record_usage(CONTEXT, 'assistant-bot', 100)
    with language_scope('zh_Hans'):
        result = await stage.process(query, 'RequireAssistantQuota')
    assert result.result_type == pipeline_entities.ResultType.INTERRUPT
    assert result.user_notice == '这个助手本月的 100 令牌额度已用完，下个月恢复。'
    assert result.structured_error['error_code'] == 'assistant_monthly_tokens_exhausted'

    await set_host_config(ap, employee_access='assigned', assistant_monthly_tokens=0)
    result = await stage.process(query, 'RequireAssistantQuota')
    assert result.structured_error['error_code'] == 'assistant_owner_not_assigned'

    await set_host_config(ap, personal_assistant=False)
    result = await stage.process(query, 'RequireAssistantQuota')
    assert result.user_notice == 'Personal assistants are turned off. Ask your administrator.'


@pytest.mark.asyncio
async def test_administrators_see_each_employees_assistant(assistant_db):
    ap = assistant_db
    await add_assistant(ap)
    await ap.bizsystem_assistant_service.record_usage(CONTEXT, 'assistant-bot', 30)
    listed = (await ap.bot_service.get_bot_employees(CONTEXT, BOT_UUID))['employees']
    assert [(e['user_id'], e['assistant']) for e in listed] == [
        ('1001', {'bot_uuid': 'assistant-bot', 'bot_enabled': False, 'month_tokens': 30})
    ]


@pytest.mark.asyncio
async def test_the_page_shows_the_assistant_and_its_usage(assistant_db):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    company_library(ap)
    assert (await service.overview(CONTEXT, BOT_UUID, HOST_CONFIG, '1001'))['assistant'] is None

    await add_assistant(ap)
    local_agent = {'model': {'primary': 'model-1'}, 'prompt': [{'role': 'system', 'content': '只回答生产问题'}]}
    ap.pipeline_service = SimpleNamespace(
        get_pipeline=AsyncMock(
            return_value={
                'config': {'ai': {'runner_config': {LOCAL_AGENT: local_agent}}},
                'extensions_preferences': {'skills': ['weekly-report']},
            }
        )
    )
    await service.record_usage(CONTEXT, 'assistant-bot', 30)
    overview = await service.overview(CONTEXT, BOT_UUID, HOST_CONFIG, '1001')
    assert overview['assistant'] == {
        'bot_uuid': 'assistant-bot',
        'model_uuid': 'model-1',
        'system_prompt': '只回答生产问题',
        'skills': ['weekly-report'],
        'wechat': {'status': 'unbound'},
        'mcp_servers': [],
    }
    # Employees see model names only, never provider settings.
    assert overview['models'] == [{'uuid': 'model-1', 'name': 'Company model'}]
    assert overview['skills'] == [{'name': 'weekly-report', 'display_name': '周报', 'description': '写周报'}]
    assert overview['usage'] == {'month': current_month(), 'used': 30, 'limit': 100}
    disabled = await service.overview(CONTEXT, BOT_UUID, {'personal_assistant': False}, '1001')
    assert disabled['enabled'] is False


def assistant_factory(ap) -> None:
    """Pipeline and bot services that build an assistant's resources as real rows."""

    async def create_pipeline(context, data):
        await ap.persistence_mgr.execute_async(
            sa.insert(LegacyPipeline).values(
                uuid='assistant-pipeline',
                workspace_uuid=WORKSPACE,
                name=data['name'],
                description='',
                for_version='test',
                stages=['Old'],
                config=data['config'],
            )
        )
        return 'assistant-pipeline'

    async def create_bot(context, data):
        await ap.persistence_mgr.execute_async(
            sa.insert(Bot).values(
                uuid='assistant-bot',
                workspace_uuid=WORKSPACE,
                name=data['name'],
                description='',
                adapter=data['adapter'],
                adapter_config=data['adapter_config'],
                enable=data['enable'],
            )
        )
        return 'assistant-bot'

    ap.pipeline_service = SimpleNamespace(
        get_default_pipeline_config=AsyncMock(
            return_value={'ai': {'runner_config': {LOCAL_AGENT: {'box-enabled': True}}}}
        ),
        create_pipeline=AsyncMock(side_effect=create_pipeline),
        configure_local_agent=AsyncMock(),
        update_pipeline_extensions=AsyncMock(),
        delete_pipeline=AsyncMock(),
        get_pipeline=AsyncMock(return_value={'extensions_preferences': {'skills': ['weekly-report']}}),
    )
    ap.bot_service = SimpleNamespace(create_bot=AsyncMock(side_effect=create_bot), delete_bot=AsyncMock())


@pytest.mark.asyncio
async def test_saving_sets_up_the_assistant_once_then_changes_it(assistant_db):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    company_library(ap)
    assistant_factory(ap)
    settings = {
        'model_uuid': 'model-1',
        'system_prompt': '只回答生产问题',
        'skills': ['weekly-report', 'weekly-report'],
    }
    await service.save(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', '张三', settings)

    pipeline = ap.pipeline_service.create_pipeline.await_args.args[1]
    assert pipeline['name'] == '张三 (personal assistant)'
    assert pipeline['config']['ai']['runner_config'][LOCAL_AGENT]['box-enabled'] is False
    stages = (await ap.persistence_mgr.execute_async(sa.select(LegacyPipeline.stages))).scalar()
    assert stages.index('RequireAssistantQuota') + 1 == stages.index('RequireRateLimitOccupancy')
    ap.pipeline_service.configure_local_agent.assert_awaited_once_with(
        CONTEXT, 'assistant-pipeline', 'model-1', '只回答生产问题', []
    )
    extensions = ap.pipeline_service.update_pipeline_extensions.await_args.kwargs
    assert extensions['bound_plugins'] == [{'author': 'langbot-team', 'name': 'LocalAgent'}]
    assert (extensions['bound_skills'], extensions['bound_mcp_servers']) == (['weekly-report'], [])
    assert not any(extensions[key] for key in ('enable_all_plugins', 'enable_all_mcp_servers', 'enable_all_skills'))
    bot = ap.bot_service.create_bot.await_args.args[1]
    # The bot waits for the employee's WeChat login and answers private chats through the Pipeline.
    assert (bot['adapter'], bot['enable'], bot['adapter_config']['token']) == ('openclaw-weixin', False, '')
    assert bot['event_bindings'][0]['target_uuid'] == 'assistant-pipeline'
    row = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant))).one()
    assert (row.host_bot_uuid, row.user_id, row.bot_uuid) == (BOT_UUID, '1001', 'assistant-bot')

    await service.save(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', '张三', {**settings, 'skills': []})
    assert ap.pipeline_service.create_pipeline.await_count == 1
    assert ap.pipeline_service.update_pipeline_extensions.await_args.kwargs['bound_skills'] == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'settings',
    [
        {'model_uuid': 'provider-model'},
        {'model_uuid': 'model-1', 'skills': ['uploaded-skill']},
        {'model_uuid': 'model-1', 'skills': 'weekly-report'},
        {'model_uuid': 'model-1', 'system_prompt': 3},
    ],
)
async def test_saving_accepts_only_company_models_and_skills(assistant_db, settings):
    ap = assistant_db
    company_library(ap)
    assistant_factory(ap)
    with pytest.raises(AssistantError) as raised:
        await ap.bizsystem_assistant_service.save(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', '张三', settings)
    assert raised.value.status == 400
    ap.pipeline_service.create_pipeline.assert_not_awaited()


@pytest.mark.asyncio
async def test_a_failed_setup_leaves_no_half_built_assistant(assistant_db):
    ap = assistant_db
    company_library(ap)
    assistant_factory(ap)
    ap.bot_service.create_bot.side_effect = ValueError('bot limit reached')
    with pytest.raises(ValueError):
        await ap.bizsystem_assistant_service.save(
            CONTEXT, BOT_UUID, HOST_CONFIG, '1001', '张三', {'model_uuid': 'model-1'}
        )
    ap.pipeline_service.delete_pipeline.assert_awaited_once_with(CONTEXT, 'assistant-pipeline')
    assert (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant))).first() is None


@pytest.mark.asyncio
async def test_employees_connect_their_own_public_mcp_servers(assistant_db, monkeypatch):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    await add_assistant(ap)
    ap.pipeline_service = SimpleNamespace(
        update_pipeline_extensions=AsyncMock(),
        get_pipeline=AsyncMock(return_value={'extensions_preferences': {'skills': ['weekly-report']}}),
    )
    ap.mcp_service = SimpleNamespace(
        create_mcp_server=AsyncMock(return_value='server-1'), delete_mcp_server=AsyncMock()
    )

    for body in (
        {'label': 'Router', 'url': 'http://192.168.1.1/mcp'},
        {'label': 'ERP', 'url': 5},
        {'url': 'https://mcp.example.com'},
    ):
        with pytest.raises(AssistantError) as raised:
            await service.add_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', body)
        assert raised.value.status == 400, body
    ap.mcp_service.create_mcp_server.assert_not_awaited()

    # Name resolution is not part of this test.
    monkeypatch.setattr(bizsystem_assistant, 'assert_safe_outbound_url', lambda url: None)
    body = {'label': ' ERP ', 'url': 'https://mcp.example.com/mcp', 'headers': {'Authorization': 'Bearer employee'}}
    await service.add_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', body)
    server = ap.mcp_service.create_mcp_server.await_args.args[1]
    # The prefix keeps the server out of every Pipeline that is not bound to it.
    assert server['name'].startswith(PERSONAL_MCP_SERVER_PREFIX)
    assert (server['mode'], server['extra_args']['url']) == ('remote', 'https://mcp.example.com/mcp')
    extensions = ap.pipeline_service.update_pipeline_extensions.await_args.kwargs
    assert (extensions['bound_mcp_servers'], extensions['bound_skills']) == (['server-1'], ['weekly-report'])
    row = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistantMCPServer))).one()
    assert (row.server_uuid, row.label) == ('server-1', 'ERP')

    with pytest.raises(AssistantError) as raised:
        await service.delete_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', row.id + 1)
    assert raised.value.status == 404
    await service.delete_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', row.id)
    assert ap.pipeline_service.update_pipeline_extensions.await_args.kwargs['bound_mcp_servers'] == []
    ap.mcp_service.delete_mcp_server.assert_awaited_once_with(CONTEXT, 'server-1')


@pytest.mark.asyncio
async def test_only_the_employee_with_an_assistant_can_change_it(assistant_db):
    service = assistant_db.bizsystem_assistant_service
    await add_assistant(assistant_db)
    with pytest.raises(AssistantError) as raised:
        await service.unbind_wechat(CONTEXT, BOT_UUID, HOST_CONFIG, '1002')
    assert (raised.value.status, raised.value.code) == (404, 'no_assistant')
    with pytest.raises(AssistantError) as raised:
        await service.unbind_wechat(CONTEXT, BOT_UUID, {'personal_assistant': False}, '1001')
    assert (raised.value.status, raised.value.code) == (403, 'assistant_disabled')


@pytest.mark.asyncio
async def test_an_owner_no_role_grants_the_host_bot_stops_their_assistant(assistant_db):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    await add_assistant(ap)
    await set_host_config(ap, employee_access='assigned')
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') == {'reason': 'not_assigned'}

    await grant_through_role(ap.persistence_mgr, '1001', BOT_UUID)
    assert await service.check_quota(CONTEXT, 'assistant-pipeline') is None


@pytest.mark.asyncio
async def test_concurrent_additions_stay_within_the_mcp_server_limit(assistant_db, monkeypatch):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    await add_assistant(ap)
    assistant_id = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant.id))).scalar()
    for n in range(bizsystem_assistant.MAX_MCP_SERVERS - 1):
        await ap.persistence_mgr.execute_async(
            sa.insert(BizSystemAssistantMCPServer).values(
                workspace_uuid=WORKSPACE, assistant_id=assistant_id, server_uuid=f'existing-{n}', label=f'{n}'
            )
        )
    created = []

    async def create_mcp_server(context, data):
        # Take as long as a real creation, so the other addition counts the servers meanwhile.
        await asyncio.sleep(0.05)
        created.append(f'new-{len(created)}')
        return created[-1]

    ap.mcp_service = SimpleNamespace(
        create_mcp_server=AsyncMock(side_effect=create_mcp_server), delete_mcp_server=AsyncMock()
    )
    ap.pipeline_service = SimpleNamespace(
        update_pipeline_extensions=AsyncMock(), get_pipeline=AsyncMock(return_value={'extensions_preferences': {}})
    )
    monkeypatch.setattr(bizsystem_assistant, 'assert_safe_outbound_url', lambda url: None)
    body = {'label': 'ERP', 'url': 'https://mcp.example.com/mcp'}

    results = await asyncio.gather(
        service.add_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', body),
        service.add_mcp_server(CONTEXT, BOT_UUID, HOST_CONFIG, '1001', body),
        return_exceptions=True,
    )
    # Either may come first; the other finds the limit reached.
    refused = [result for result in results if result is not None]
    assert len(refused) == 1 and isinstance(refused[0], AssistantError) and refused[0].code == 'too_many'
    assert created == ['new-0']
    bound = ap.pipeline_service.update_pipeline_extensions.await_args.kwargs['bound_mcp_servers']
    assert len(bound) == bizsystem_assistant.MAX_MCP_SERVERS


@pytest.mark.asyncio
async def test_unbinding_wechat_stops_a_login_in_progress(assistant_db):
    ap = assistant_db
    service = ap.bizsystem_assistant_service
    await add_assistant(ap)
    assistant_id = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant.id))).scalar()
    login = asyncio.create_task(asyncio.sleep(60))
    service._wechat_logins[(WORKSPACE, assistant_id)] = {'task': login, 'created_at': time.time()}
    ap.bot_service.update_bot = AsyncMock()

    await service.unbind_wechat(CONTEXT, BOT_UUID, HOST_CONFIG, '1001')

    # Otherwise a QR code scanned afterwards would bind the account again.
    with pytest.raises(asyncio.CancelledError):
        await login
    assert service._wechat_logins == {}
    assert ap.bot_service.update_bot.await_args.args[2]['enable'] is False


async def add_assistant_with_mcp_server(ap) -> None:
    """An assistant with one MCP server, on a database that enforces foreign keys as Core's
    SQLite does, so deleting a row runs its ON DELETE CASCADE."""
    engine = ap.persistence_mgr.get_db_engine()
    sa.event.listen(engine.sync_engine, 'connect', _enable_foreign_keys)
    # Connections pooled before the listener do not enforce them.
    await engine.dispose()
    await add_assistant(ap)
    assistant_id = (await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant.id))).scalar()
    await ap.persistence_mgr.execute_async(
        sa.insert(MCPServer).values(
            uuid='server-1', workspace_uuid=WORKSPACE, name=f'{PERSONAL_MCP_SERVER_PREFIX}1', mode='remote'
        )
    )
    await ap.persistence_mgr.execute_async(
        sa.insert(BizSystemAssistantMCPServer).values(
            workspace_uuid=WORKSPACE, assistant_id=assistant_id, server_uuid='server-1', label='ERP'
        )
    )


async def assistant_rows(ap) -> list:
    """The assistant and MCP ownership rows left."""
    return [
        *(await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistant.id))).all(),
        *(await ap.persistence_mgr.execute_async(sa.select(BizSystemAssistantMCPServer.id))).all(),
    ]


@pytest.mark.asyncio
async def test_deleting_the_host_bot_deletes_its_assistants(assistant_db):
    ap = assistant_db
    await add_assistant_with_mcp_server(ap)
    ap.mcp_service = SimpleNamespace(delete_mcp_server=AsyncMock())
    # The administrator may have deleted the assistant's Pipeline already.
    ap.pipeline_service = SimpleNamespace(delete_pipeline=AsyncMock(side_effect=WorkspaceNotFoundError('gone')))
    ap.platform_mgr = SimpleNamespace(remove_bot=AsyncMock())

    await ap.bot_service.delete_bot(CONTEXT, BOT_UUID)

    ap.mcp_service.delete_mcp_server.assert_awaited_once_with(CONTEXT, 'server-1')
    ap.pipeline_service.delete_pipeline.assert_awaited_once_with(CONTEXT, 'assistant-pipeline')
    assert [call.args[1] for call in ap.platform_mgr.remove_bot.await_args_list] == ['assistant-bot', BOT_UUID]
    assert (await ap.persistence_mgr.execute_async(sa.select(Bot.uuid))).all() == []
    assert await assistant_rows(ap) == []


@pytest.mark.asyncio
async def test_deleting_an_assistant_bot_deletes_its_pipeline_and_mcp_servers(assistant_db):
    ap = assistant_db
    await add_assistant_with_mcp_server(ap)
    calls = []
    ap.mcp_service = SimpleNamespace(delete_mcp_server=AsyncMock(side_effect=lambda c, u: calls.append(('mcp', u))))
    ap.pipeline_service = SimpleNamespace(
        delete_pipeline=AsyncMock(side_effect=lambda c, u: calls.append(('pipeline', u)))
    )
    ap.platform_mgr = SimpleNamespace(remove_bot=AsyncMock(side_effect=lambda c, u: calls.append(('bot', u))))

    # An administrator deletes the assistant's bot from the bot list.
    await ap.bot_service.delete_bot(CONTEXT, 'assistant-bot')

    # The Pipeline goes last: it cannot be deleted while a bot still routes to it.
    assert calls == [('mcp', 'server-1'), ('bot', 'assistant-bot'), ('pipeline', 'assistant-pipeline')]
    assert (await ap.persistence_mgr.execute_async(sa.select(Bot.uuid))).scalars().all() == [BOT_UUID]
    # The employee can set up a new assistant: nothing of the old one is left.
    assert await assistant_rows(ap) == []


def personal_session(name: str) -> RuntimeMCPSession:
    """A remote MCP session whose Workspace placement is current."""
    ap = SimpleNamespace(
        logger=Mock(),
        workspace_service=SimpleNamespace(
            get_execution_binding=AsyncMock(return_value=SimpleNamespace(instance_uuid=CONTEXT.instance_uuid))
        ),
    )
    return RuntimeMCPSession(
        name, {'uuid': 'server-1', 'mode': 'remote', 'url': 'http://127.0.0.1:9/mcp', 'timeout': 1}, True, ap, CONTEXT
    )


@pytest.mark.asyncio
async def test_personal_mcp_servers_are_checked_on_every_connect(monkeypatch):
    connected = []

    async def connect(self):
        connected.append(self.server_name)
        raise RuntimeError('connect')

    monkeypatch.setattr(RuntimeMCPSession, '_init_remote_server', connect)
    # The address an employee's server resolves to may change after it was added.
    with pytest.raises(UnsafeOutboundUrlError):
        await personal_session(f'{PERSONAL_MCP_SERVER_PREFIX}1-abcd1234')._lifecycle_loop()
    # Administrators' servers may live in the own network.
    with pytest.raises(RuntimeError, match='connect'):
        await personal_session('ERP')._lifecycle_loop()
    assert connected == ['ERP']
