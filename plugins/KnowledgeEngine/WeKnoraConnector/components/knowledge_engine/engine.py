import json

import httpx
from pkg.weknora_accounts import accounts, selected_libraries

from langbot_plugin.api.definition.components.knowledge_engine import KnowledgeEngine
from langbot_plugin.api.entities.builtin.provider.message import ContentElement
from langbot_plugin.api.entities.builtin.rag import RetrievalContext, RetrievalResponse, RetrievalResultEntry


class WeKnoraEngine(KnowledgeEngine):
    @classmethod
    def get_capabilities(cls) -> list[str]:
        return []

    async def on_knowledge_base_create(self, kb_id: str, config: dict) -> None:
        groups = selected_libraries(config)
        configured = accounts(self.plugin.get_config())
        if any(account_id not in configured for account_id in groups):
            raise ValueError('The selected account is not configured')

    async def ingest(self, context):
        raise NotImplementedError('Manage documents in the source library')

    async def delete_document(self, kb_id, document_id):
        raise NotImplementedError('Manage documents in the source library')

    async def retrieve(self, context: RetrievalContext) -> RetrievalResponse:
        config = self.plugin.get_config()
        base = (config.get('api_base_url') or '').strip().rstrip('/')
        groups = selected_libraries(context.creation_settings)
        available = accounts(config)
        if not base or any(owner not in available for owner in groups):
            raise ValueError('The selected account is not configured')
        results = {}
        async with httpx.AsyncClient(trust_env=False, timeout=30) as client:
            for owner, libraries in groups.items():
                response = await client.post(
                    f'{base}/knowledge-search',
                    headers={'X-API-Key': available[owner]['api_key']},
                    json={'query': context.query, 'knowledge_base_ids': list(libraries)},
                )
                response.raise_for_status()
                payload = response.json()
                if payload.get('success') is not True or 'data' not in payload:
                    raise ValueError('Xiaoai Knowledge Base search failed')
                for hit in payload['data'] or []:
                    library = hit['knowledge_base_id']
                    if library not in libraries:
                        raise ValueError('Xiaoai Knowledge Base returned a result outside the selected scope')
                    identity = (owner, library, hit['id'])
                    score = float(hit['score'])
                    if identity in results and results[identity].score >= score:
                        continue
                    title = hit.get('knowledge_title') or hit.get('knowledge_filename') or hit['knowledge_id']
                    results[identity] = RetrievalResultEntry(
                        id=json.dumps(identity, ensure_ascii=False)
                        if 'libraries' in context.creation_settings
                        else hit['id'],
                        content=[ContentElement.from_text(hit['content'])],
                        metadata={
                            'source_id': hit['knowledge_id'],
                            'source_name': title,
                            'document_name': title,
                            'knowledge_base_id': library,
                            'account_id': owner,
                            'chunk_id': hit['id'],
                            'account_name': available[owner]['name'],
                            'knowledge_base_name': libraries[library],
                        },
                        score=score,
                        distance=1.0 - score,
                    )
        ranked = sorted(results.values(), key=lambda entry: entry.score, reverse=True)
        return RetrievalResponse(results=ranked, total_found=len(ranked))
