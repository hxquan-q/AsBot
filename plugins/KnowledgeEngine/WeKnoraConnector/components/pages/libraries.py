import httpx
from pkg.weknora_accounts import accounts

from langbot_plugin.api.definition.components.page import Page, PageRequest, PageResponse


class Libraries(Page):
    async def handle_api(self, request: PageRequest) -> PageResponse:
        if request.method != 'GET':
            return PageResponse.fail('Unknown library operation')
        config = self.plugin.get_config()
        available = accounts(config)
        if request.endpoint == '/accounts':
            return PageResponse.ok({'accounts': [{'id': k, 'name': v['name']} for k, v in available.items()]})
        if request.endpoint == '/libraries':
            owner = 'default'
        elif request.endpoint.startswith('/libraries/'):
            owner = request.endpoint.removeprefix('/libraries/')
        else:
            return PageResponse.fail('Unknown library operation')
        base = (config.get('api_base_url') or '').strip().rstrip('/')
        key = available.get(owner, {}).get('api_key')
        if not base or not key:
            return PageResponse.ok({'status': 'unconfigured'})

        try:
            async with httpx.AsyncClient(trust_env=False, timeout=15) as client:
                response = await client.get(f'{base}/knowledge-bases', headers={'X-API-Key': key})
            if response.status_code in (401, 403):
                return PageResponse.ok({'status': 'denied'})
            response.raise_for_status()
            payload = response.json()
        except (httpx.HTTPError, ValueError):
            return PageResponse.fail('Library service unavailable')

        if (
            not isinstance(payload, dict)
            or payload.get('success') is not True
            or not isinstance(payload.get('data'), list)
        ):
            return PageResponse.fail('Invalid library list')
        libraries = []
        for row in payload['data']:
            if not isinstance(row, dict) or not all(
                isinstance(row.get(k), str) and row[k].strip() for k in ('id', 'name')
            ):
                return PageResponse.fail('Invalid library entry')
            libraries.append({'id': row['id'], 'name': row['name']})
        return PageResponse.ok({'status': 'ready', 'libraries': libraries})
