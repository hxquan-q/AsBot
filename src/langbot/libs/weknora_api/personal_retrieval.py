"""Read-only retrieval on an already authorized, single-account WeKnora connection.

The caller owns the HTTP session and its fixed API base URL, account and space.
This adapter performs no login, token storage or workspace KB registration.
"""

from __future__ import annotations

import json
import re
from collections.abc import Sequence
from typing import Any, Protocol, TypeVar

import httpx
from pydantic import BaseModel, ConfigDict, Field, TypeAdapter
from langbot_plugin.api.entities.builtin.provider.message import ContentElement
from langbot_plugin.api.entities.builtin.rag import RetrievalResponse, RetrievalResultEntry

from .client import _read_limited_response
from .errors import WeKnoraAPIError


class Library(BaseModel):
    model_config = ConfigDict(strict=True)

    id: str = Field(min_length=1)
    name: str


class _Hit(BaseModel):
    model_config = ConfigDict(strict=True)

    id: str = Field(min_length=1)
    knowledge_id: str = Field(min_length=1)
    knowledge_base_id: str = Field(min_length=1)
    knowledge_title: str | None = None
    knowledge_filename: str | None = None
    content: str = Field(min_length=1)
    score: float | None = Field(default=None, allow_inf_nan=False)


_LIBRARIES = TypeAdapter(list[Library])
_HITS = TypeAdapter(list[_Hit])
_Rows = TypeVar('_Rows')


class _PromptResult(Protocol):
    @property
    def metadata(self) -> dict[str, Any]: ...


def cited_sources(answer: str, prompt_results: Sequence[_PromptResult]) -> dict[int, dict]:
    """Resolve numbered citations against the exact ordered results used in this answer."""
    sources = {}
    for match in re.finditer(r'\[([1-9][0-9]{0,8})\]', answer):
        index = int(match[1])
        if index <= len(prompt_results):
            source = prompt_results[index - 1].metadata.get('weknora_source')
            keys = ('knowledge_base_id', 'document_id', 'chunk_id', 'title')
            if isinstance(source, dict) and all(isinstance(source.get(key), str) and source[key] for key in keys):
                sources[index] = {key: source[key] for key in keys}
    return sources


class PersonalRetrieval:
    def __init__(self, account_session: httpx.AsyncClient):
        self._session = account_session

    async def _rows(self, method: str, path: str, schema: TypeAdapter[_Rows], payload: dict | None = None) -> _Rows:
        async with self._session.stream(method, path, follow_redirects=False, json=payload) as response:
            if response.status_code in (401, 403):
                raise PermissionError(f'WeKnora denied access ({response.status_code})')
            if response.status_code != 200:
                raise WeKnoraAPIError(f'WeKnora returned HTTP {response.status_code}')
            body = await _read_limited_response(response)
        try:
            result = json.loads(body)
            if isinstance(result, dict) and result.get('success') is True:
                return schema.validate_python(result.get('data'))
        except ValueError:
            pass
        raise WeKnoraAPIError('Unexpected WeKnora response')

    async def list_libraries(self) -> list[Library]:
        return await self._rows('GET', 'knowledge-bases', _LIBRARIES)

    async def retrieve(self, library_id: str, query: str) -> RetrievalResponse:
        if not any(library.id == library_id for library in await self.list_libraries()):
            raise PermissionError('Selected library is unavailable')
        hits = await self._rows('POST', 'knowledge-search', _HITS, {'query': query, 'knowledge_base_ids': [library_id]})
        if any(hit.knowledge_base_id != library_id for hit in hits):
            raise WeKnoraAPIError('Search returned a different library')
        results = [
            RetrievalResultEntry(
                id=hit.id,
                content=[ContentElement(type='text', text=hit.content)],
                # The API returns ranked hits. Preserve their order in the SDK distance field.
                distance=index,
                score=hit.score,
                metadata={
                    'weknora_source': {
                        'knowledge_base_id': library_id,
                        'document_id': hit.knowledge_id,
                        'chunk_id': hit.id,
                        'title': hit.knowledge_title or hit.knowledge_filename or hit.knowledge_id,
                    },
                },
            )
            for index, hit in enumerate(hits)
        ]
        return RetrievalResponse(results=results, total_found=len(results))
