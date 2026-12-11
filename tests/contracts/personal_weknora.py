"""Run with ASBOT_WEKNORA_TEST_BINARY pointing to the companion Go router test binary."""

import asyncio
import dataclasses
import os
import ssl
from pathlib import Path
from types import SimpleNamespace

import httpx
import pytest
import sqlalchemy
from sqlalchemy.ext.asyncio import create_async_engine

from langbot.pkg.entity.persistence.bstorage import BinaryStorage
from tests.unit_tests.platform.test_bizsystem_adapter import (
    BOT_UUID,
    CorePersistence,
    bearer,
    build_adapter,
    client_for,
    token,
)


from tests.e2e.test_local_runner_fake_provider import (
    FAKE_MODEL_UUID,
    LOCAL_RUNNER_ID,
    _inject_llm_model,
    _invoke_payload_texts,
    _run_local_agent_probe,
)

pytest_plugins = ['tests.e2e.test_local_runner_fake_provider']
pytestmark = pytest.mark.personal_weknora


@pytest.mark.contract('weknora_personal_binding')
@pytest.mark.asyncio
async def test_personal_grant_through_embedded_chat(tmp_path, monkeypatch):
    binary = os.getenv('ASBOT_WEKNORA_TEST_BINARY')
    if not binary:
        pytest.fail('ASBOT_WEKNORA_TEST_BINARY is required for personal authorization contracts')
    ready = tmp_path / 'fixture'
    process = await asyncio.create_subprocess_exec(
        binary,
        '-test.run',
        '^TestAsBotGrantLifecycle$',
        env={**os.environ, 'ASBOT_SYNTHETIC_BRIDGE': str(ready), 'GIN_MODE': 'release'},
    )
    engine = create_async_engine(f'sqlite+aiosqlite:///{tmp_path / "bindings.db"}')
    try:
        async with asyncio.timeout(15):
            while not ready.exists() or not ready.read_text():
                if process.returncode is not None:
                    pytest.fail('Synthetic WeKnora fixture exited before startup')
                await asyncio.sleep(0.05)
        endpoint = ready.read_text()
        monkeypatch.setenv('SSL_CERT_FILE', str(ready) + '.pem')
        adapter = build_adapter(weknora_origin=endpoint)
        adapter.runtime.execution_context = dataclasses.replace(
            adapter.runtime.execution_context, placement_generation=1
        )
        adapter.runtime.ap.instance_config = SimpleNamespace(data={'system': {'jwt': {'secret': 'synthetic-instance'}}})
        adapter.runtime.ap.persistence_mgr = CorePersistence(engine)
        async with engine.begin() as connection:
            await connection.run_sync(BinaryStorage.__table__.create)
        chat = client_for(adapter)
        root = f'/bots/{BOT_UUID}/'

        actor = {**bearer(), 'X-AsBot-Employee-ID': '1001'}
        before = await chat.get(root + 'personal-knowledge', headers=actor)
        assert before.status_code == 403
        async with httpx.AsyncClient(base_url=endpoint, verify=ssl.create_default_context(), trust_env=False) as remote:
            alice = {'Authorization': 'Bearer fixture-alice'}
            issued = await remote.post(
                '/api/v1/asbot/grant', headers=alice, json={'tenant_id': 7, 'knowledge_base_ids': ['A']}
            )
            assert issued.status_code == 201
            grant = issued.json()['token']
            changed = {**bearer(token(sub='another-employee')), 'X-AsBot-Employee-ID': '1001'}
            assert (
                await chat.post(root + 'personal-knowledge', headers=changed, json={'token': grant})
            ).status_code == 409
            bound = await chat.post(root + 'personal-knowledge', headers=actor, json={'token': grant})
            assert bound.status_code == 200
            assert (await bound.get_json())['data'] == {'libraries': [{'id': 'A', 'name': 'A'}]}
            async with engine.connect() as connection:
                ciphertext = (await connection.execute(sqlalchemy.select(BinaryStorage.value))).scalar_one()
                assert grant.encode() not in ciphertext
            other = {**bearer(token(sub='another-employee')), 'X-AsBot-Employee-ID': 'another-employee'}
            assert (await chat.get(root + 'personal-knowledge', headers=other)).status_code == 403
            assert (
                await remote.delete('/api/v1/asbot/grant', params={'tenant_id': 7}, headers=alice)
            ).status_code == 204
            assert (await chat.get(root + 'personal-knowledge', headers=actor)).status_code == 403
            assert (await chat.post(root + 'personal-knowledge/disconnect/', headers=actor)).status_code == 200
            async with engine.connect() as connection:
                assert (await connection.execute(sqlalchemy.select(BinaryStorage.value))).first() is None
    finally:
        Path(str(ready) + '.done').touch()
        try:
            await asyncio.wait_for(process.wait(), 5)
        except TimeoutError:
            process.terminate()
            await process.wait()
        await engine.dispose()


@pytest.mark.contract('weknora_chat_retrieval')
def test_embedded_personal_library_answer(
    local_agent_e2e_tmpdir, local_agent_runtime_process, local_agent_e2e_port, tmp_path, monkeypatch
):
    """Exercise both HTTP entrypoints, the installed LocalAgent, and the run-scoped model API."""
    from tests.unit_tests.platform.test_bizsystem_adapter import PUBLIC_KEY

    async def probe(ap):
        ready = tmp_path / 'weknora'
        proc = await asyncio.create_subprocess_exec(
            os.environ['ASBOT_WEKNORA_TEST_BINARY'],
            '-test.run',
            '^TestAsBotGrantLifecycle$',
            env={**os.environ, 'ASBOT_SYNTHETIC_BRIDGE': str(ready), 'GIN_MODE': 'release'},
        )
        try:
            async with asyncio.timeout(10):
                while not ready.exists() or not ready.read_text():
                    if proc.returncode is not None:
                        pytest.fail('Synthetic WeKnora fixture failed to start')
                    await asyncio.sleep(0.05)
            monkeypatch.setenv('SSL_CERT_FILE', str(ready) + '.pem')
            origin = ready.read_text()
            provider = await _inject_llm_model(ap)
            stream_inputs = []
            stream = provider.invoke_llm_stream

            async def record_stream(*args, **kwargs):
                stream_inputs.append(str([msg.model_dump() for msg in kwargs['messages']]))
                async for chunk in stream(*args, **kwargs):
                    yield chunk

            monkeypatch.setattr(provider, 'invoke_llm_stream', record_stream)
            provider.queue_llm_responses('{"statements":[{"text":"Fixture answer.","sources":[1]}]}')
            ctx = await ap.plugin_connector._current_execution_context()
            agent = await ap.agent_service.create_agent(
                ctx,
                {
                    'kind': 'agent',
                    'name': 'Test reader',
                    'config': {
                        'runner': {'id': LOCAL_RUNNER_ID},
                        'runner_config': {LOCAL_RUNNER_ID: {'model': {'primary': FAKE_MODEL_UUID}}},
                    },
                },
            )
            bot = await ap.bot_service.create_bot(
                ctx,
                {
                    'name': 'Test employee',
                    'adapter': 'bizsystem',
                    'enable': True,
                    'adapter_config': {
                        'jwt_public_key': PUBLIC_KEY,
                        'employee_access': 'all',
                        'weknora_origin': origin,
                        'weknora_answer_model': FAKE_MODEL_UUID,
                    },
                    'event_bindings': ap.bot_service._message_routes('agent', agent['uuid']),
                },
            )
            async with (
                httpx.AsyncClient(base_url=origin, trust_env=False, verify=ssl.create_default_context()) as remote,
                httpx.AsyncClient(
                    base_url=f'http://127.0.0.1:{local_agent_e2e_port}/bots/{bot}/',
                    headers={**bearer(), 'X-AsBot-Employee-ID': '1001'},
                    trust_env=False,
                    timeout=60,
                ) as chat,
            ):
                issued = await remote.post(
                    '/api/v1/asbot/grant',
                    headers={'Authorization': 'Bearer fixture-alice'},
                    json={'tenant_id': 7, 'knowledge_base_ids': ['A']},
                )
                assert issued.status_code == 201
                grant = issued.json()['token']
                bound = await chat.post('personal-knowledge', json={'token': grant})
                assert bound.status_code == 200
                assert bound.json()['data']['libraries'] == [{'id': 'A', 'name': 'A'}]
                excerpt = await chat.post('messages', json={'text': 'Find the test excerpt', 'library_id': 'A'})
                assert (
                    excerpt.status_code == 200 and 'Synthetic evidence.' in excerpt.text and 'chunk-1' in excerpt.text
                )
                assert provider._invoke_count == 0
                history = await chat.get('messages')
                assert 'Find the test excerpt' in history.text and 'chunk-1' in history.text
                regular = await chat.post('messages', json={'text': 'An unrelated ordinary question'})
                assert 'Fake stream chunk' in regular.text
                assert len(stream_inputs) == 1
                plain_input = stream_inputs[0]
                assert 'An unrelated ordinary question' in plain_input
                for sensitive in ('Find the test excerpt', 'Synthetic evidence.', 'chunk-1', 'doc-1'):
                    assert sensitive not in plain_input
                assert provider._invoke_count == 0
                outside = await chat.post('messages', json={'text': 'test', 'library_id': 'B'})
                assert 'grant_required' in outside.text and 'Synthetic evidence.' not in outside.text
                reply = await chat.post(
                    'messages', json={'text': 'What does the fixture say?', 'library_id': 'A', 'model_answer': True}
                )
                assert reply.status_code == 200 and 'event: done' in reply.text
                assert 'Fixture answer. [1]' in reply.text and 'A / doc-1 / chunk-1' in reply.text
                history = await chat.get('messages')
                assert 'Fixture answer.' in history.text and 'chunk-1' in history.text
                assert provider._invoke_count == 1 and not provider._last_funcs
                model_input = str(_invoke_payload_texts(provider))
                assert 'Synthetic evidence.' in model_input and grant not in model_input
                revoked = await remote.delete(
                    '/api/v1/asbot/grant', params={'tenant_id': 7}, headers={'Authorization': 'Bearer fixture-alice'}
                )
                assert revoked.status_code == 204
                denied = await chat.post('messages', json={'text': 'retry', 'library_id': 'A', 'model_answer': True})
                assert 'grant_required' in denied.text and provider._invoke_count == 1
        finally:
            Path(str(ready) + '.done').touch()
            try:
                await asyncio.wait_for(proc.wait(), 5)
            except TimeoutError:
                proc.terminate()
                await proc.wait()

    _run_local_agent_probe(local_agent_e2e_tmpdir, probe)
