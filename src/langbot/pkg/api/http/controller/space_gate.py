"""AsBot: hide the upstream Space HTTP routes while ``space.enabled`` is off.

The routes stay registered so upstream merges keep working; a request hook
answers them with 404 ``space_disabled`` instead.
"""

from __future__ import annotations

import re

import quart

from ....utils import brand

SPACE_ROUTE_PATTERNS = tuple(
    re.compile(pattern)
    for pattern in (
        # Space account login, binding and credits.
        r'^/api/v1/user/space/',
        r'^/api/v1/user/space-credits$',
        r'^/api/v1/user/bind-space$',
        # Sharing to Space and the Space prompt/workflow libraries.
        r'^/api/v1/space-share(/|$)',
        # Publishing a plugin to the Space marketplace.
        r'^/api/v1/plugins/[^/]+/[^/]+/space-upload(/|$)',
        # Marketplace installs and upgrades.
        r'^/api/v1/plugins/install/marketplace$',
        r'^/api/v1/plugins/[^/]+/[^/]+/upgrade$',
    )
)


def is_space_route(path: str) -> bool:
    return any(pattern.match(path) for pattern in SPACE_ROUTE_PATTERNS)


def install(quart_app: quart.Quart, ap) -> None:
    """Register the request hook on the Core Quart app."""

    @quart_app.before_request
    async def reject_disabled_space_routes():
        if not is_space_route(quart.request.path) or brand.space_enabled(ap.instance_config.data):
            return None
        return quart.jsonify(
            {'code': 'space_disabled', 'msg': 'Upstream Space services are disabled on this instance'}
        ), 404
