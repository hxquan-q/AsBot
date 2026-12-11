"""Account-scoped WeKnora protocol checks with synthetic data and no network."""

import json

import httpx
import pytest

from langbot.libs.weknora_api.errors import WeKnoraAPIError
from langbot.libs.weknora_api.personal_retrieval import PersonalRetrieval, cited_sources


def hit(library, chunk):
    return {
        'knowledge_base_id': library,
        'knowledge_id': 'doc-' + chunk,
        'knowledge_title': 'Synthetic ' + chunk,
        'id': chunk,
        'content': 'Synthetic text ' + chunk,
        'score': 0.75,
    }


@pytest.mark.asyncio
async def test_two_accounts_selection_revocation_and_answer_citations():
    visible = {'alice': ['alpha', 'beta'], 'bob': ['gamma']}
    searches = []

    def serve(request):
        identity = request.headers['x-test-principal']
        if request.url.path == '/api/v1/knowledge-bases':
            assert request.method == 'GET'
            data = [{'id': library, 'name': library.title()} for library in visible[identity]]
        else:
            assert (request.method, request.url.path) == ('POST', '/api/v1/knowledge-search')
            payload = json.loads(request.content)
            assert payload == {'query': 'synthetic question', 'knowledge_base_ids': ['beta']}
            searches.append((identity, payload))
            data = [hit('beta', 'first'), hit('beta', 'second')]
        return httpx.Response(200, json={'success': True, 'data': data})

    def connection(identity):
        return httpx.AsyncClient(
            base_url='https://fixture.invalid/api/v1/',
            headers={'X-Test-Principal': identity},
            transport=httpx.MockTransport(serve),
        )

    async with connection('alice') as first, connection('bob') as second:
        alice, bob = PersonalRetrieval(first), PersonalRetrieval(second)
        assert [lib.id for lib in await alice.list_libraries()] == ['alpha', 'beta']
        assert [lib.id for lib in await bob.list_libraries()] == ['gamma']
        with pytest.raises(PermissionError):
            await bob.retrieve('beta', 'synthetic question')
        response = await alice.retrieve('beta', 'synthetic question')
        assert response.total_found == 2
        assert response.results[1].content[0].text == 'Synthetic text second'
        prompt_results = list(reversed(response.results))
        sources = cited_sources('Synthetic answer [1], repeated [1], invalid [0] [3].', prompt_results)
        assert sources == {
            1: {
                'knowledge_base_id': 'beta',
                'document_id': 'doc-second',
                'chunk_id': 'second',
                'title': 'Synthetic second',
            }
        }
        visible['alice'].remove('beta')
        with pytest.raises(PermissionError):
            await alice.retrieve('beta', 'synthetic question')
        assert len(searches) == 1


@pytest.mark.asyncio
@pytest.mark.parametrize(
    'status, error', [(401, PermissionError), (403, PermissionError), (302, WeKnoraAPIError), (500, WeKnoraAPIError)]
)
async def test_remote_failure_is_not_an_empty_result(status, error):
    def serve(request):
        if request.method == 'GET':
            return httpx.Response(200, json={'success': True, 'data': [{'id': 'alpha', 'name': 'Alpha'}]})
        return httpx.Response(
            status, text='sensitive upstream diagnostic', headers={'location': 'https://other.invalid/'}
        )

    async with httpx.AsyncClient(
        base_url='https://fixture.invalid/api/v1/', transport=httpx.MockTransport(serve)
    ) as client:
        with pytest.raises(error) as exc:
            await PersonalRetrieval(client).retrieve('alpha', 'synthetic')
        assert str(status) in str(exc.value)
        assert 'sensitive' not in str(exc.value)


@pytest.mark.asyncio
@pytest.mark.parametrize('rows', [[], [hit('alpha', 'one'), hit('other', 'two')], [{'id': 'untraceable'}]])
async def test_empty_results_and_invalid_provenance(rows):
    def serve(request):
        data = [{'id': 'alpha', 'name': 'Alpha'}] if request.method == 'GET' else rows
        return httpx.Response(200, json={'success': True, 'data': data})

    async with httpx.AsyncClient(
        base_url='https://fixture.invalid/api/v1/', transport=httpx.MockTransport(serve)
    ) as client:
        api = PersonalRetrieval(client)
        if rows:
            with pytest.raises(WeKnoraAPIError):
                await api.retrieve('alpha', 'synthetic')
        else:
            assert (await api.retrieve('alpha', 'synthetic')).results == []
