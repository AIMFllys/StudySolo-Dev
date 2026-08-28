"""JWT Bearer Token validation middleware for protected API routes.

Uses Pure ASGI middleware to avoid response body buffering
that breaks SSE / StreamingResponse.

NOTE: BaseHTTPMiddleware wraps response body and consumes it fully
before forwarding — this kills SSE streaming. Pure ASGI middleware
passes the response through without buffering.
"""

import logging
import re
import time
from types import SimpleNamespace

import httpx
from fastapi import Request
from fastapi.responses import JSONResponse
from jose import JWTError, jwt
from starlette.types import ASGIApp, Receive, Scope, Send

from app.core.config import get_settings
from app.core.database import get_db
from app.services.api_token_service import TOKEN_PREFIX, verify_bearer

logger = logging.getLogger(__name__)

_JWKS_CACHE: dict[str, object] = {"keys": [], "expires_at": 0.0}
_JWKS_CACHE_SECONDS = 300

# Routes that do NOT require authentication
UNPROTECTED_PATHS = {
    "/api/auth/register",
    "/api/auth/login",
    "/api/auth/logout",
    "/api/auth/refresh",
    "/api/auth/sync-session",
    "/api/auth/forgot-password",
    "/api/auth/reset-password",
    "/api/auth/reset-password-with-code",
    "/api/auth/resend-verification",
    "/api/auth/send-code",
    "/api/auth/captcha-challenge",
    "/api/auth/captcha-token",
    "/api/health",
    "/api/workflow/marketplace",
    "/docs",
    "/openapi.json",
    "/redoc",
}

# Regex patterns for dynamic public routes (no auth required, but token
# is still extracted if present so get_optional_user can personalize)
_SOFT_AUTH_PATTERNS = [
    re.compile(r"^/api/workflow/[^/]+/public$"),
]


class JWTAuthMiddleware:
    """Validate JWT for all /api/* routes except the unprotected ones.

    Implemented as a pure ASGI middleware (NOT BaseHTTPMiddleware) so that
    streaming responses (SSE, chunked transfer) pass through without buffering.
    """

    def __init__(self, app: ASGIApp) -> None:
        self.app = app

    async def __call__(self, scope: Scope, receive: Receive, send: Send) -> None:
        # Only process HTTP requests
        if scope["type"] != "http":
            await self.app(scope, receive, send)
            return

        request = Request(scope, receive)
        path = request.url.path

        # Always allow CORS preflight requests through
        if request.method == "OPTIONS":
            await self.app(scope, receive, send)
            return

        # Admin paths are handled by AdminJWTMiddleware — skip here
        if path.startswith("/api/admin/"):
            await self.app(scope, receive, send)
            return

        # Only protect /api/* routes
        if not path.startswith("/api/"):
            await self.app(scope, receive, send)
            return

        # Skip unprotected paths
        if path in UNPROTECTED_PATHS:
            await self.app(scope, receive, send)
            return

        # Soft-auth paths: extract token if present but don't block unauthenticated
        if any(p.match(path) for p in _SOFT_AUTH_PATTERNS):
            token = _extract_token(request)
            if token:
                try:
                    db = await get_db()
                    resolved = await _resolve_user(db, token)
                    if resolved is not None:
                        request.state.user = resolved
                        if "tier" in resolved.__dict__:
                            request.state.user_tier = resolved.__dict__["tier"]
                except Exception:
                    pass  # best-effort: anonymous fallback
            await self.app(scope, receive, send)
            return

        # Extract token from Authorization header or cookie
        token = _extract_token(request)
        if not token:
            logger.debug("No token found for %s", path)
            response = JSONResponse(
                status_code=401,
                content={"detail": "Token 无效或已过期"},
            )
            await response(scope, receive, send)
            return

        # Resolve the token against Account JWT, PAT (sk_studysolo_*), or Supabase JWT.
        try:
            db = await get_db()
            resolved = await _resolve_user(db, token)
            if resolved is None:
                logger.debug("No user resolved for token on %s", path)  # nosemgrep: python.lang.security.audit.logging.logger-credential-leak.python-logger-credential-disclosure
                response = JSONResponse(
                    status_code=401,
                    content={"detail": "Token 无效或已过期"},
                )
                await response(scope, receive, send)
                return
            request.state.user = resolved
            # PAT path already knows the tier cheaply — propagate it.
            if "tier" in resolved.__dict__:
                request.state.user_tier = resolved.__dict__["tier"]
            logger.debug("Auth OK: user=%s for %s", resolved.id, path)
        except Exception as e:
            logger.warning("Auth error for %s: %s", path, e)
            response = JSONResponse(
                status_code=401,
                content={"detail": "Token 无效或已过期"},
            )
            await response(scope, receive, send)
            return

        # Pass through to the next middleware/route — NO response buffering
        await self.app(scope, receive, send)


def _extract_token(request: Request) -> str | None:
    """Return the token from Bearer header or access_token cookie.

    Accepts Account JWT, Supabase JWT, or Personal Access Token (``sk_studysolo_``).
    """
    auth_header = request.headers.get("Authorization", "")
    if auth_header.startswith("Bearer "):
        return auth_header[len("Bearer "):]
    return request.cookies.get("access_token")


async def _resolve_user(db, token: str):
    """Resolve a token to a user-like object with ``.id``, ``.email``, ``.user_metadata``.

    - Tokens starting with ``sk_studysolo_`` are treated as PATs.
    - RS256 tokens from account.1037solo.com are verified through JWKS.
    - Everything else falls through to Supabase ``auth.get_user`` during migration.

    Returns ``None`` on any failure so the caller can emit 401.
    """
    if token.startswith(TOKEN_PREFIX):
        pat = await verify_bearer(db, token)
        if not pat:
            return None
        # Mirror the shape of a supabase-py User object so downstream
        # get_current_user can stay unchanged.
        return SimpleNamespace(
            id=pat["user_id"],
            email=pat["email"],
            user_metadata={"role": "user"},
            # Extras: the middleware propagates these into request.state so
            # get_current_user can skip a DB round-trip for tier.
            tier=pat.get("tier", "free"),
            auth_source="pat",
        )

    account_user = await _resolve_account_jwt(token)
    if account_user is not None:
        return account_user

    # Legacy fallback: accept a raw Supabase Auth JWT (issued by the old
    # direct-login/direct-OAuth flow) as a last resort. Disabled by default
    # once login has moved to account.1037solo.com — set
    # ENABLE_LEGACY_AUTH=true in backend/.env to temporarily re-enable.
    if not get_settings().enable_legacy_auth:
        return None

    result = await db.auth.get_user(token)
    if not result or not result.user:
        return None
    return result.user


async def _resolve_account_jwt(token: str):
    settings = get_settings()
    try:
        header = jwt.get_unverified_header(token)
    except JWTError:
        return None

    if header.get("alg") != "RS256":
        return None

    kid = header.get("kid")
    if not kid:
        return None

    key = await _get_account_jwk(kid)
    if key is None:
        return None

    try:
        payload = jwt.decode(
            token,
            key,
            algorithms=["RS256"],
            issuer=settings.account_issuer,
            audience=settings.account_audience,
            options={"verify_at_hash": False},
        )
    except JWTError as exc:
        logger.debug("Account JWT verification failed: %s", exc)
        return None

    subject = payload.get("sub")
    if not subject:
        return None

    return SimpleNamespace(
        id=subject,
        email=payload.get("email") or "",
        user_metadata={"role": payload.get("role") or "user"},
        tier=payload.get("tier") or "free",
        auth_source="account",
        sid=payload.get("sid"),
        jti=payload.get("jti"),
    )


async def _get_account_jwk(kid: str) -> dict | None:
    keys = await _get_account_jwks()
    for key in keys:
        if key.get("kid") == kid:
            return key
    return None


async def _get_account_jwks() -> list[dict]:
    now = time.time()
    cached_keys = _JWKS_CACHE.get("keys")
    if isinstance(cached_keys, list) and now < float(_JWKS_CACHE.get("expires_at") or 0):
        return cached_keys

    settings = get_settings()
    try:
        # trust_env=False: the default picks up the OS system proxy (e.g. a
        # local Clash/V2ray client), which cannot reach localhost and turns
        # every JWKS fetch into a 502 — silently breaking Account JWT auth.
        async with httpx.AsyncClient(timeout=5.0, trust_env=False) as client:
            response = await client.get(settings.account_jwks_url)
            response.raise_for_status()
            payload = response.json()
    except Exception as exc:
        logger.warning("Failed to fetch Account JWKS: %s", exc)
        return cached_keys if isinstance(cached_keys, list) else []

    keys = payload.get("keys") if isinstance(payload, dict) else None
    if not isinstance(keys, list):
        return cached_keys if isinstance(cached_keys, list) else []

    _JWKS_CACHE["keys"] = keys
    _JWKS_CACHE["expires_at"] = now + _JWKS_CACHE_SECONDS
    return keys
