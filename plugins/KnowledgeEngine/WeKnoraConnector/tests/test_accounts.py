import json
from pathlib import Path
import sys
from types import SimpleNamespace

import httpx
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from components.knowledge_engine.engine import WeKnoraEngine
from components.pages.libraries import Libraries
from langbot_plugin.api.definition.components.page import PageRequest


def fixture(monkeypatch, *, outside=False):
    config = {
        'api_base_url': 'https://fixture.invalid/api/v1',
        'api_key': 'first',
        'accounts': {'extra': {'name': 'Extra', 'api_key': 'second'}},
    }
    scope = SimpleNamespace(plugin=SimpleNamespace(get_config=lambda: config))
    calls = []

    def remote(req):
        key = req.headers['X-API-Key']
        if req.method == 'GET':
            calls.append((key, 'catalog'))
            return httpx.Response(200, json={'success': True, 'data': [{'id': 'common', 'name': 'Manual'}]})
        ids = json.loads(req.content)['knowledge_base_ids']
        calls.append((key, ids))
        hits = [
            {
                'id': 'chunk',
                'knowledge_id': 'doc',
                'knowledge_base_id': 'unexpected' if outside else k,
                'score': 0.75,
                'content': 'approved',
                'knowledge_title': 'Manual',
            }
            for k in ids
        ]
        return httpx.Response(200, json={'success': True, 'data': hits})

    client = httpx.AsyncClient
    monkeypatch.setattr(httpx, 'AsyncClient', lambda **kw: client(transport=httpx.MockTransport(remote), **kw))
    return scope, calls


@pytest.mark.asyncio
async def test_multi_account_scope_and_legacy(monkeypatch):
    scope, calls = fixture(monkeypatch)
    selections = [
        {'account_id': 'default', 'id': 'common'},
        {'account_id': 'extra', 'id': 'common'},
        {'account_id': 'default', 'id': 'other'},
    ]
    ctx = SimpleNamespace(query='q', creation_settings={'libraries': selections + selections[:1]})
    result = await WeKnoraEngine.retrieve(scope, ctx)
    assert calls == [('first', ['common', 'other']), ('second', ['common'])]
    assert len(set(x.id for x in result.results)) == 3
    assert {(x.metadata['account_id'], x.metadata['knowledge_base_id']) for x in result.results} == {
        ('default', 'common'),
        ('extra', 'common'),
        ('default', 'other'),
    }
    ctx.creation_settings = {'knowledge_base_id': 'common'}
    legacy = await WeKnoraEngine.retrieve(scope, ctx)
    assert legacy.results[0].id == 'chunk' and calls[-1] == ('first', ['common'])


@pytest.mark.asyncio
async def test_catalog_and_invalid_scope(monkeypatch):
    scope, calls = fixture(monkeypatch, outside=True)
    response = await Libraries.handle_api(scope, PageRequest(endpoint='/accounts', method='GET'))
    assert {a['id'] for a in response.data['accounts']} == {'default', 'extra'}
    assert all(set(a) == {'id', 'name'} for a in response.data['accounts'])
    for owner, expected in (('default', 'first'), ('extra', 'second')):
        result = await Libraries.handle_api(scope, PageRequest(endpoint=f'/libraries/{owner}', method='GET'))
        assert result.data['status'] == 'ready'
        assert calls.pop() == (expected, 'catalog')
    unknown = await Libraries.handle_api(scope, PageRequest(endpoint='/libraries/removed', method='GET'))
    assert unknown.data['status'] == 'unconfigured'
    for settings in [{'libraries': []}, {'libraries': [{'account_id': 'missing', 'id': 'common'}]}]:
        with pytest.raises(ValueError):
            await WeKnoraEngine.retrieve(scope, SimpleNamespace(creation_settings=settings, query='q'))
    assert not calls
    with pytest.raises(ValueError, match='outside'):
        await WeKnoraEngine.retrieve(
            scope, SimpleNamespace(creation_settings={'knowledge_base_id': 'common'}, query='q')
        )
