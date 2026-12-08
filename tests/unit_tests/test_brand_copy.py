"""AsBot product name in backend messages and built-in component manifests."""

from __future__ import annotations

import json

import pytest

from langbot.pkg import i18n
from langbot.pkg.discover.engine import Component
from langbot.pkg.utils import importutil

import yaml


@pytest.mark.parametrize('language', i18n.SUPPORTED_LANGUAGES)
def test_backend_messages_name_the_product(language):
    assert 'AsBot' in i18n.t('Show the LangBot version', locale=language)
    compat = i18n.t(
        'The declared LangBot version range is incompatible with the current version ({current})',
        locale=language,
        current='4.12.0',
    )
    assert 'LangBot' not in compat and '4.12.0' in compat
    assert 'LangBot' not in i18n.t('No plugin version is compatible with this LangBot version', locale=language)


def test_error_text_applies_the_product_copy_in_english():
    message = 'No plugin version is compatible with this LangBot version'
    assert i18n.error_text('plugin_version_unavailable', message) == (
        'No plugin version is compatible with this platform version'
    )


def test_component_manifests_show_the_product_name_without_upstream_links():
    manifest = yaml.safe_load(importutil.read_resource_file('pkg/platform/adapters/aiocqhttp/manifest.yaml'))
    assert 'help_links' in manifest['spec']

    plain = Component(owner='builtin', manifest=manifest, rel_path='aiocqhttp/manifest.yaml').to_plain_dict()

    text = json.dumps(plain, ensure_ascii=False)
    assert 'LangBot' not in text
    assert 'AsBot' in text
    assert 'help_links' not in plain['spec']
    assert plain['name'] == manifest['metadata']['name']
