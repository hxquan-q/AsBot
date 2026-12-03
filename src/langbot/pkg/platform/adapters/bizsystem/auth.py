"""Verification of the user token issued by the host business system."""

from __future__ import annotations

import jwt
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa

from langbot.pkg.platform.adapters.bizsystem.types import Caller

ALGORITHM = 'RS256'

# Tolerated clock difference between the host system and LangBot.
LEEWAY_SECONDS = 30


class TokenError(Exception):
    """The request carries no usable user token."""


class TokenVerifier:
    """Checks RS256 tokens against the public key the administrator configured."""

    def __init__(self, config: dict):
        pem = str(config.get('jwt_public_key') or '').strip()
        if not pem:
            raise ValueError('bizsystem adapter missing config: jwt_public_key')
        try:
            key = serialization.load_pem_public_key(pem.encode())
        except Exception as exc:
            raise ValueError('bizsystem jwt_public_key is not a PEM public key') from exc
        if not isinstance(key, rsa.RSAPublicKey):
            raise ValueError('bizsystem jwt_public_key must be an RSA public key')
        self._key = key
        self._issuer = str(config.get('jwt_issuer') or '').strip() or None
        self._audience = str(config.get('jwt_audience') or '').strip() or None
        self._user_id_claim = str(config.get('user_id_claim') or '').strip() or 'sub'
        self._user_name_claim = str(config.get('user_name_claim') or '').strip() or 'name'

    def verify(self, authorization: str | None) -> Caller:
        """Return the caller named by an ``Authorization: Bearer`` header."""
        scheme, _, token = (authorization or '').partition(' ')
        token = token.strip()
        if scheme.lower() != 'bearer' or not token:
            raise TokenError('missing bearer token')
        try:
            claims = jwt.decode(
                token,
                self._key,
                algorithms=[ALGORITHM],
                issuer=self._issuer,
                audience=self._audience,
                leeway=LEEWAY_SECONDS,
                options={
                    'require': ['exp'],
                    'verify_iss': self._issuer is not None,
                    'verify_aud': self._audience is not None,
                },
            )
        except jwt.PyJWTError as exc:
            raise TokenError(str(exc)) from exc
        user_id = claims.get(self._user_id_claim)
        if isinstance(user_id, bool) or not isinstance(user_id, (str, int)) or str(user_id).strip() == '':
            raise TokenError(f'token has no {self._user_id_claim} claim')
        user_id = str(user_id).strip()
        user_name = claims.get(self._user_name_claim)
        return Caller(
            user_id=user_id,
            user_name=str(user_name).strip() if isinstance(user_name, str) and user_name.strip() else user_id,
            token=token,
        )
