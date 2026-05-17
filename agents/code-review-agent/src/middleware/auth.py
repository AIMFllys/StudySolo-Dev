import time

import httpx
from fastapi import Header
from jose import JWTError, jwt

from src.config import get_settings
from src.schemas.response import AgentHTTPError

_JWKS_CACHE: dict[str, object] = {"keys": [], "expires_at": 0.0}
_JWKS_CACHE_SECONDS = 300


def verify_api_key(
    authorization: str | None = Header(default=None, alias="Authorization"),
) -> None:
    settings = get_settings()
    token = (authorization or "").removeprefix("Bearer").strip()

    if token and _verify_account_s2s_jwt(token):
        return

    if settings.static_key_fallback_enabled and token and token == settings.api_key:
        return

    raise AgentHTTPError(
        status_code=401,
        message="Invalid bearer token",
        error_type="authentication_error",
        code="invalid_api_key",
    )


def _verify_account_s2s_jwt(token: str) -> bool:
    settings = get_settings()
    try:
        header = jwt.get_unverified_header(token)
    except JWTError:
        return False

    if header.get("alg") != "RS256":
        return False

    kid = header.get("kid")
    if not kid:
        return False

    key = _get_account_jwk(kid)
    if key is None:
        return False

    audience = settings.account_audience or f"studysolo-agent-{settings.agent_name}"
    try:
        payload = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            issuer=settings.account_issuer,
            audience=audience,
            options={"verify_at_hash": False},
        )
    except JWTError:
        return False

    return bool(payload.get("sub") and payload.get("scope"))


def _get_account_jwk(kid: str) -> dict | None:
    for key in _get_account_jwks():
        if key.get("kid") == kid:
            return key
    return None


def _get_account_jwks() -> list[dict]:
    now = time.time()
    cached_keys = _JWKS_CACHE.get("keys")
    if isinstance(cached_keys, list) and now < float(_JWKS_CACHE.get("expires_at") or 0):
        return cached_keys

    settings = get_settings()
    try:
        with httpx.Client(timeout=5.0) as client:
            response = client.get(settings.account_jwks_url)
            response.raise_for_status()
            payload = response.json()
    except Exception:
        return cached_keys if isinstance(cached_keys, list) else []

    keys = payload.get("keys") if isinstance(payload, dict) else None
    if not isinstance(keys, list):
        return cached_keys if isinstance(cached_keys, list) else []

    _JWKS_CACHE["keys"] = keys
    _JWKS_CACHE["expires_at"] = now + _JWKS_CACHE_SECONDS
    return keys
