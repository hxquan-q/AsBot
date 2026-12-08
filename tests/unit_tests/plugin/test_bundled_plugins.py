"""AsBot bundled plugins built from the in-tree ``plugins/`` directory."""

from __future__ import annotations

import io
import zipfile
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
import yaml

from langbot.pkg.api.application import plugin_operations
from langbot.pkg.plugin import bundled


def test_bundled_list_describes_the_shipped_runner_and_knowledge_engine():
    plugins = {f'{item["author"]}/{item["name"]}': item for item in bundled.list_bundled()}

    local_agent = plugins['langbot-team/LocalAgent']
    assert local_agent['components'].get('Runner', 0) >= 1
    assert 'agent' in local_agent['runner_usages']
    assert local_agent['icon'].startswith('data:image/')
    assert local_agent['label']['zh_Hans']

    lang_rag = plugins['langbot-team/LangRAG']
    assert lang_rag['components'].get('KnowledgeEngine', 0) >= 1


def test_build_bundled_packages_the_in_tree_source():
    content, filename = bundled.build_bundled('langbot-team', 'LocalAgent')

    assert filename.endswith('.lbpkg')
    with zipfile.ZipFile(io.BytesIO(content)) as archive:
        manifest = yaml.safe_load(archive.read('manifest.yaml'))
    assert manifest['metadata']['name'] == 'LocalAgent'


def test_only_listed_plugins_inside_the_plugins_directory_are_bundled(monkeypatch):
    with pytest.raises(bundled.BundledPluginNotFound):
        bundled.build_bundled('langbot-team', 'NotBundled')

    monkeypatch.setattr(bundled, '_entries', lambda: ['../src', 'Runner/LocalAgent'])
    assert [item['name'] for item in bundled.list_bundled()] == ['LocalAgent']


@pytest.mark.asyncio
async def test_install_bundled_reports_unknown_plugins_as_not_found(monkeypatch):
    monkeypatch.setattr(plugin_operations, '_check_limit', AsyncMock())
    payload = plugin_operations.BundledInstallInput(plugin_author='langbot-team', plugin_name='NotBundled')

    with pytest.raises(plugin_operations.ApplicationAPIException) as raised:
        await plugin_operations.install_bundled(SimpleNamespace(), SimpleNamespace(), payload)

    assert raised.value.error.status_code == 404
    assert raised.value.error.code == 'bundled_plugin_not_found'
