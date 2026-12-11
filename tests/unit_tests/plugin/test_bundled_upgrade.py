from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest

from langbot.pkg.api.application import plugin_operations
from langbot.pkg.api.context import ExecutionContext
from langbot.pkg.plugin import bundled
from langbot.pkg.plugin.connector import PluginRuntimeConnector


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ('source', 'marker', 'match', 'expected', 'reads'),
    [
        ('local', True, False, True, 0),
        ('local', False, True, False, 0),
        ('local', None, True, True, 1),
        ('local', None, False, False, 1),
        ('marketplace', None, True, False, 0),
        ('github', True, True, False, 0),
    ],
)
async def test_catalog_uses_install_origin_or_exact_legacy_package(monkeypatch, source, marker, match, expected, reads):
    meta = {'author': 'langbot-team', 'name': 'LocalAgent', 'version': '0.2.20'}
    info = {'_manifest': {'metadata': meta}}
    if marker is not None:
        info['_bundled'] = marker
    row = SimpleNamespace(
        plugin_author=meta['author'],
        plugin_name=meta['name'],
        install_info=info,
        install_source=source,
        artifact_digest='fixture',
    )
    connector = SimpleNamespace(
        _load_workspace_settings=AsyncMock(return_value=[row]),
        _load_artifact_package=AsyncMock(return_value=b'package'),
    )
    monkeypatch.setattr(bundled, 'matches_legacy_local_agent', lambda package: match)
    result = await PluginRuntimeConnector.bundled_install_versions(connector, object(), [meta])
    assert result == ({('langbot-team', 'LocalAgent'): '0.2.20'} if expected else {})
    assert connector._load_artifact_package.await_count == reads


@pytest.mark.asyncio
async def test_corrupt_legacy_artifact_only_disqualifies_its_own_upgrade():
    context = ExecutionContext(instance_uuid='instance-a', workspace_uuid='workspace-a', placement_generation=1)
    corrupt = SimpleNamespace(
        plugin_author='langbot-team',
        plugin_name='LocalAgent',
        install_source='local',
        install_info={'_manifest': {'metadata': {'version': '0.2.20'}}},
        artifact_digest='a' * 64,
    )
    healthy = SimpleNamespace(
        plugin_author='langbot-team',
        plugin_name='LangRAG',
        install_source='local',
        install_info={'_bundled': True, '_manifest': {'metadata': {'version': '0.0.1'}}},
    )
    read = AsyncMock(return_value=SimpleNamespace(scalar_one_or_none=lambda: b'corrupt synthetic package'))
    connector = object.__new__(PluginRuntimeConnector)
    ap = SimpleNamespace(plugin_connector=connector, persistence_mgr=SimpleNamespace(execute_async=read))
    connector.ap = ap
    connector.require_workspace_context = AsyncMock(return_value=context)
    connector._load_workspace_settings = AsyncMock(return_value=[corrupt, healthy])
    connector.install_plugin = AsyncMock()

    with pytest.raises(ValueError, match='failed digest verification'):
        await connector._load_artifact_package(context, corrupt.artifact_digest)
    catalog = (await plugin_operations.list_bundled(ap, context, None))['plugins']
    bases = {row['name']: row['bundled_update_base'] for row in catalog}
    assert bases['LocalAgent'] is None
    assert bases['LangRAG'] == '0.0.1'

    payload = plugin_operations.BundledInstallInput(
        plugin_author='langbot-team', plugin_name='LocalAgent', upgrade_from='0.2.20'
    )
    with pytest.raises(plugin_operations.ApplicationAPIException) as rejected:
        await plugin_operations.install_bundled(ap, context, payload)
    assert (rejected.value.error.status_code, rejected.value.error.code) == (409, 'bundled_upgrade_unavailable')
    connector.install_plugin.assert_not_awaited()

    read.side_effect = ValueError('unrelated storage failure')
    with pytest.raises(ValueError, match='unrelated storage failure'):
        await plugin_operations.list_bundled(ap, context, None)
