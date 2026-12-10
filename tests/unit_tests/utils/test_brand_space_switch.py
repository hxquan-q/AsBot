"""AsBot master switch for the upstream Space services (``space.enabled``)."""

from __future__ import annotations

import os
from importlib import import_module
from types import SimpleNamespace
from unittest.mock import patch

import pytest

from langbot.pkg.utils import brand


@pytest.mark.parametrize(
    'config, space, marketplace, models',
    [
        ({}, False, False, False),
        ({'space': {'enabled': False}, 'plugin': {'enable_marketplace': True}}, False, False, False),
        ({'space': {'enabled': 'true'}}, False, False, False),
        ({'space': {'enabled': True}}, True, True, True),
        ({'space': {'enabled': True}, 'plugin': {'enable_marketplace': False}}, True, False, True),
        ({'space': {'enabled': True, 'disable_models_service': True}}, True, True, False),
    ],
)
def test_space_switch_gates_marketplace_and_models(config, space, marketplace, models):
    assert brand.space_enabled(config) is space
    assert brand.marketplace_enabled(config) is marketplace
    assert brand.models_service_enabled(config) is models


def test_space_switch_defaults_off_and_env_override_stays_boolean():
    load_config = import_module('langbot.pkg.core.stages.load_config')

    assert load_config._complete_runtime_policy_defaults({})['space'] == {'enabled': False}
    kept = load_config._complete_runtime_policy_defaults({'space': {'url': 'https://space.example.invalid'}})
    assert kept['space'] == {'url': 'https://space.example.invalid', 'enabled': False}

    with patch.dict(os.environ, {'SPACE__ENABLED': 'true'}, clear=True):
        result = load_config._apply_env_overrides_to_config(load_config._complete_runtime_policy_defaults({}))
    assert result['space']['enabled'] is True


@pytest.mark.parametrize(
    'config, single',
    [
        ({}, True),
        ({'workspace': {}}, True),
        ({'workspace': {'single_admin': True}}, True),
        ({'workspace': {'single_admin': 'false'}}, True),
        ({'workspace': {'single_admin': False}}, False),
        ({'workspace': {'single_admin': None}}, True),
    ],
)
def test_single_admin_switch_defaults_on_and_only_explicit_false_opens(config, single):
    assert brand.single_admin(config) is single


def test_single_admin_defaults_backfilled_before_env_override():
    load_config = import_module('langbot.pkg.core.stages.load_config')

    assert load_config._complete_runtime_policy_defaults({})['workspace'] == {'single_admin': True}
    kept = load_config._complete_runtime_policy_defaults({'workspace': {'invitations': {}}})
    assert kept['workspace'] == {'invitations': {}, 'single_admin': True}

    with patch.dict(os.environ, {'WORKSPACE__SINGLE_ADMIN': 'false'}, clear=True):
        result = load_config._apply_env_overrides_to_config(load_config._complete_runtime_policy_defaults({}))
    assert result['workspace']['single_admin'] is False


def test_space_service_refuses_calls_while_space_is_off():
    from langbot.pkg.api.http.service.space import SpaceService

    service = SpaceService(SimpleNamespace(instance_config=SimpleNamespace(data={'space': {'url': 'https://x'}})))
    with pytest.raises(brand.SpaceDisabled):
        service._get_space_config()


@pytest.mark.asyncio
async def test_marketplace_download_is_refused_while_space_is_off():
    from langbot.pkg.plugin.connector import PluginRuntimeConnector

    connector = PluginRuntimeConnector.__new__(PluginRuntimeConnector)
    connector.ap = SimpleNamespace(instance_config=SimpleNamespace(data={'plugin': {'enable_marketplace': True}}))
    with pytest.raises(ValueError, match='marketplace is disabled'):
        await connector._download_marketplace_package(None, 'example', 'plugin', None)
