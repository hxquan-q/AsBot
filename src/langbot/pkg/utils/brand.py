"""AsBot product identity and the upstream services switch.

AsBot is a fork of LangBot. The product name shown to users lives here, and so
does the single switch for the upstream LangBot Space services (account login
and binding, plugin marketplace, models service, sharing and uploads, prompt
and workflow libraries, release checks, telemetry and surveys).

``space.enabled`` defaults to ``false`` (see ``load_config``). The switch does
not rewrite the configuration: with it on, the existing per-feature settings
(``plugin.enable_marketplace``, ``space.disable_models_service`` ...) apply as
before.
"""

from __future__ import annotations

import typing

NAME = 'AsBot'

# Catalog key; the translations live in ``pkg/i18n/brand.py``.
SPACE_DISABLED_MESSAGE = 'Upstream Space services are disabled on this instance (space.enabled is false)'


class SpaceDisabled(ValueError):
    """An upstream Space service was requested while ``space.enabled`` is off.

    Subclasses ``ValueError`` so callers that already treat Space failures as
    "service unavailable" keep doing so.
    """

    def __init__(self) -> None:
        super().__init__(SPACE_DISABLED_MESSAGE)


def _section(config: typing.Mapping[str, typing.Any] | None, key: str) -> typing.Mapping[str, typing.Any]:
    section = (config or {}).get(key)
    return section if isinstance(section, dict) else {}


def space_enabled(config: typing.Mapping[str, typing.Any] | None) -> bool:
    """Whether the upstream Space services may be used at all."""
    return _section(config, 'space').get('enabled', False) is True


def single_admin(config: typing.Mapping[str, typing.Any] | None) -> bool:
    """Whether this instance keeps one administrator: members and invitations off.

    ``workspace.single_admin`` defaults to ``true`` (see ``load_config``); only
    an explicit ``false`` restores the upstream multi-member Workspace.
    """
    return _section(config, 'workspace').get('single_admin', True) is not False


def marketplace_enabled(config: typing.Mapping[str, typing.Any] | None) -> bool:
    """Whether the upstream plugin marketplace may be used."""
    return space_enabled(config) and _section(config, 'plugin').get('enable_marketplace', True) is not False


def models_service_enabled(config: typing.Mapping[str, typing.Any] | None) -> bool:
    """Whether the upstream "LangBot Models" service may be used."""
    return space_enabled(config) and not _section(config, 'space').get('disable_models_service', False)


def require_space(config: typing.Mapping[str, typing.Any] | None) -> None:
    """Raise ``SpaceDisabled`` unless the Space services are enabled."""
    if not space_enabled(config):
        raise SpaceDisabled()
