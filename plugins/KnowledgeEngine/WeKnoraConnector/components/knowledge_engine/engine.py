import httpx

from langbot_plugin.api.definition.components.knowledge_engine import KnowledgeEngine
from langbot_plugin.api.entities.builtin.provider.message import ContentElement
from langbot_plugin.api.entities.builtin.rag import RetrievalContext, RetrievalResponse, RetrievalResultEntry


class WeKnoraEngine(KnowledgeEngine):
    @classmethod
    def get_capabilities(cls) -> list[str]:
        return []

    async def ingest(self, context):
        raise NotImplementedError("Manage documents in the source library")

    async def delete_document(self, kb_id, document_id):
        raise NotImplementedError("Manage documents in the source library")

    async def retrieve(self, context: RetrievalContext) -> RetrievalResponse:
        config = self.plugin.get_config()
        base = (config.get("api_base_url") or "").strip().rstrip("/")
        key = (config.get("api_key") or "").strip()
        library = (context.creation_settings.get("knowledge_base_id") or "").strip()
        if not (base and key and library):
            raise ValueError("Configure the Xiaoai Knowledge Base API URL, retrieval key and library ID")

        async with httpx.AsyncClient(trust_env=False, timeout=30) as client:
            response = await client.post(
                f"{base}/knowledge-search",
                headers={"X-API-Key": key},
                json={"query": context.query, "knowledge_base_ids": [library]},
            )
        response.raise_for_status()
        payload = response.json()
        if payload.get("success") is not True or "data" not in payload:
            raise ValueError("Xiaoai Knowledge Base search failed")
        results = []
        for hit in payload["data"] or []:
            if hit["knowledge_base_id"] != library:
                raise ValueError("Xiaoai Knowledge Base returned a result outside the selected library")
            score = float(hit["score"])
            document_name = hit.get("knowledge_title") or hit.get("knowledge_filename") or hit["knowledge_id"]
            results.append(RetrievalResultEntry(
                id=hit["id"],
                content=[ContentElement.from_text(hit["content"])],
                metadata={
                    "source_id": hit["knowledge_id"],
                    "source_name": document_name,
                    "document_name": document_name,
                    "knowledge_base_id": library,
                },
                score=score,
                distance=1.0 - score,
            ))
        return RetrievalResponse(results=results, total_found=len(results))
