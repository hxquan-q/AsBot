"""Employee-owned WeKnora grants for the embedded private chat."""

import base64
import hashlib
import hmac
import json
import re
import ssl

from cryptography.fernet import Fernet, InvalidToken
import httpx

from langbot.libs.weknora_api.personal_retrieval import PersonalRetrieval
from langbot.pkg.api.application import capabilities


class PersonalKnowledge:
    def __init__(self, runtime, endpoint: str, user_id: str):
        url = httpx.URL(endpoint)
        if (
            url.scheme != 'https'
            or not url.host
            or url.userinfo
            or url.query
            or url.fragment
            or url.path not in ('', '/')
        ):
            raise ValueError('A fixed HTTPS WeKnora origin is required')
        self.base = str(url.copy_with(path='/api/v1/asbot/read/'))
        self.ap = runtime.ap
        self.context = runtime.execution_context
        binding = json.dumps([self.context.workspace_uuid, runtime.bot_entity.uuid, user_id]).encode()
        self.owner = hashlib.sha256(binding).hexdigest()
        secret = self.ap.instance_config.data['system']['jwt']['secret']
        if not secret:
            raise ValueError('Instance key is unavailable')
        material = hmac.digest(
            secret.encode(), b'asbot.personal-knowledge.v1\x00' + binding + self.base.encode(), 'sha256'
        )
        self.cipher = Fernet(base64.urlsafe_b64encode(material))

    def _session(self, token):
        return httpx.AsyncClient(
            base_url=self.base,
            headers={'Authorization': 'Bearer ' + token},
            trust_env=False,
            verify=ssl.create_default_context(),
            follow_redirects=False,
            timeout=15,
        )

    async def bind(self, token: str):
        if not isinstance(token, str) or not re.fullmatch(r'asbot1\.[0-9a-f]{64}\.[0-9a-f]{64}', token):
            raise ValueError('Invalid AsBot grant')
        async with self._session(token) as client:
            libraries = await PersonalRetrieval(client).list_libraries()
        value = base64.b64encode(self.cipher.encrypt(token.encode())).decode()
        await capabilities.storage_set(self.ap, self.context, 'personal_knowledge', self.owner, 'grant', value)
        return libraries

    async def _token(self):
        value = await capabilities.storage_get(self.ap, self.context, 'personal_knowledge', self.owner, 'grant')
        if value is None:
            raise PermissionError('A personal grant is required')
        try:
            return self.cipher.decrypt(value).decode()
        except InvalidToken:
            raise PermissionError('Reconnect the personal grant') from None

    async def disconnect(self):
        await capabilities.storage_delete(self.ap, self.context, 'personal_knowledge', self.owner, 'grant')

    async def libraries(self):
        async with self._session(await self._token()) as client:
            return await PersonalRetrieval(client).list_libraries()

    async def search(self, library: str, query: str):
        async with self._session(await self._token()) as client:
            return await PersonalRetrieval(client).retrieve(library, query)
