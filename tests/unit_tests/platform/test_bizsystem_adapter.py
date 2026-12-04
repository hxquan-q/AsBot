"""Unit coverage for the embedded business system adapter (unified webhook mode)."""

from __future__ import annotations

import asyncio
import base64
import contextlib
import datetime
import hashlib
import hmac
import json
import pathlib
import time
import uuid
from types import SimpleNamespace
from unittest.mock import AsyncMock

import jwt
import pytest
import quart
import sqlalchemy as sa
import yaml
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import ec, rsa
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.agent.runner.reply_stream import ReplyStreamRequest, ReplyStreamSession
from langbot.pkg.agent.runner.transcript_store import TranscriptStore
from langbot.pkg.api.application.contracts import ApplicationAPIException
from langbot.pkg.api.context import ExecutionContext
from langbot.pkg.api.http.service.bot import BotService
from langbot.pkg.api.http.service.monitoring import MonitoringService
from langbot.pkg.discover.engine import Component
from langbot.pkg.entity.persistence.agent_run import AgentRun
from langbot.pkg.entity.persistence.base import Base
from langbot.pkg.entity.persistence.bot import Bot
from langbot.pkg.entity.persistence.monitoring import MonitoringSession
from langbot.pkg.entity.persistence.workspace import Workspace
from langbot.pkg.persistence.mgr import PersistenceManager
from langbot.pkg.platform.adapters.bizsystem import turns
from langbot.pkg.platform.adapters.bizsystem.adapter import BizSystemAdapter
from langbot.pkg.platform.adapters.bizsystem.message_converter import transcript_text
from langbot.pkg.platform.botmgr import RuntimeBot
from langbot.pkg.platform.processing_indicator import processing_indicator
from langbot.pkg.workspace.errors import WorkspaceNotFoundError
from langbot_plugin.api.definition.abstract.platform.event_logger import AbstractEventLogger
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


async def record(store, role, content, *, user='1001', bot=BOT_UUID, workspace=WORKSPACE, **message):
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
        ({'content_json': None, 'content': 'preview'}, 'preview'),
        ({'content_json': {'content': None}, 'content': None}, ''),
    ],
    ids=['whole-message', 'text-parts', 'preview-only', 'no-text'],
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
    service = BotService(SimpleNamespace(persistence_mgr=CorePersistence(engine)))
    adapter = build_adapter(employee_access='assigned')
    adapter.runtime.ap = SimpleNamespace(bot_service=service)
    yield adapter, service
    await engine.dispose()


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
    # The latest visit names the user and comes first.
    assert [(e['user_id'], e['user_name'], e['assigned']) for e in listed] == [
        ('1002', '李四', False),
        ('1001', '张三丰', False),
    ]
    assert listed[1]['first_seen_at'] <= listed[1]['last_seen_at']


@pytest.mark.asyncio
async def test_an_assigned_only_bot_answers_assigned_employees(employees):
    adapter, service = employees
    adapter.register_listener(platform_events.EBAEvent, AsyncMock())
    client = client_for(adapter)
    for method, path in (('GET', 'session'), ('POST', 'messages'), ('GET', 'messages'), ('POST', 'reset')):
        response = await client.open(f'/bots/{BOT_UUID}/{path}', method=method, headers=bearer(), json={'text': 'hi'})
        assert response.status_code == 403
        assert (await response.get_json())['code'] == 'not_assigned'
    adapter.listeners[platform_events.EBAEvent].assert_not_awaited()

    await service.assign_bot_employee(WORKSPACE, BOT_UUID, '1001')
    await service.assign_bot_employee(WORKSPACE, BOT_UUID, '1001')
    assert (await client.get(f'/bots/{BOT_UUID}/session', headers=bearer())).status_code == 200
    assert [e['assigned'] for e in await service.get_bot_employees(WORKSPACE, BOT_UUID)] == [True]
    # Another employee stays out.
    response = await client.get(f'/bots/{BOT_UUID}/session', headers=bearer(token(sub='1002')))
    assert response.status_code == 403

    await service.unassign_bot_employee(WORKSPACE, BOT_UUID, '1001')
    assert (await client.get(f'/bots/{BOT_UUID}/session', headers=bearer())).status_code == 403


@pytest.mark.asyncio
async def test_available_bots_are_the_ones_the_token_opens_for_this_user(employees):
    adapter, service = employees
    # Listing works before any assignment, so a host page can tell the user what to open.
    assert await available_bots(adapter) == [QUALITY_BOT]
    await service.assign_bot_employee(WORKSPACE, BOT_UUID, '1001')
    assert sorted(await available_bots(adapter)) == sorted([BOT_UUID, QUALITY_BOT])
    assert await available_bots(adapter, bearer(token(sub='1002'))) == [QUALITY_BOT]

    response = await client_for(adapter).get(
        f'/bots/{BOT_UUID}/available-bots', headers=bearer(token(OTHER_PRIVATE_KEY))
    )
    assert response.status_code == 401


@pytest.mark.asyncio
async def test_only_registered_employees_and_business_system_bots_take_assignments(employees):
    _, service = employees
    with pytest.raises(WorkspaceNotFoundError):
        await service.assign_bot_employee(WORKSPACE, BOT_UUID, 'never-signed-in')
    await client_for(employees[0]).get(f'/bots/{BOT_UUID}/session', headers=bearer())
    with pytest.raises(ApplicationAPIException) as raised:
        await service.assign_bot_employee(WORKSPACE, 'web-bot', '1001')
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
