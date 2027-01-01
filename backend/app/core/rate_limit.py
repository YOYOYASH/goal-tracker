from __future__ import annotations

import time
from typing import Optional, Tuple

from fastapi import Request
from fastapi.responses import JSONResponse
from jwt import InvalidTokenError
from starlette.middleware.base import BaseHTTPMiddleware

from app.core.config import Settings, get_settings
from app.core.security import decode_token
from app.services.cache import get_cache_store

_EXEMPT_PATHS = {"/", "/api/health", "/docs", "/redoc", "/openapi.json"}


def _extract_client_ip(request: Request) -> str:
    forwarded = request.headers.get("x-forwarded-for")
    if forwarded:
        first = forwarded.split(",")[0].strip()
        if first:
            return first
    real_ip = (request.headers.get("x-real-ip") or "").strip()
    if real_ip:
        return real_ip
    return request.client.host if request.client and request.client.host else "unknown"


def _extract_subject(request: Request) -> str:
    auth_header = request.headers.get("authorization") or ""
    if auth_header.lower().startswith("bearer "):
        token = auth_header[7:].strip()
        if token:
            try:
                claims = decode_token(token)
                sub = claims.get("sub")
                if sub:
                    return f"u:{sub}"
            except InvalidTokenError:
                pass
    return f"ip:{_extract_client_ip(request)}"


def _select_rule(
    method: str, path: str, settings: Settings, request: Request
) -> Optional[Tuple[str, int, int, str]]:
    if method == "OPTIONS" or path in _EXEMPT_PATHS or not path.startswith(settings.api_prefix):
        return None

    if path.startswith(f"{settings.api_prefix}/auth/") and not path.endswith("/auth/me"):
        return (
            "auth",
            settings.rate_limit_auth_requests,
            settings.rate_limit_auth_window_seconds,
            f"ip:{_extract_client_ip(request)}",
        )

    if path in {
        f"{settings.api_prefix}/coach/query",
        f"{settings.api_prefix}/goals/approach-framing",
    }:
        return (
            "ai_coach",
            settings.rate_limit_coach_requests,
            settings.rate_limit_coach_window_seconds,
            _extract_subject(request),
        )

    if path in {
        f"{settings.api_prefix}/integrations/gcal/sync",
        f"{settings.api_prefix}/backups/run",
        f"{settings.api_prefix}/exports/json",
        f"{settings.api_prefix}/exports/csv",
    }:
        return (
            "sync_heavy",
            settings.rate_limit_sync_requests,
            settings.rate_limit_sync_window_seconds,
            _extract_subject(request),
        )

    if method == "POST" and path.startswith(f"{settings.api_prefix}/share/"):
        return (
            "share_write",
            settings.rate_limit_share_requests,
            settings.rate_limit_share_window_seconds,
            f"ip:{_extract_client_ip(request)}",
        )

    return (
        "default",
        settings.rate_limit_default_requests,
        settings.rate_limit_default_window_seconds,
        _extract_subject(request),
    )


class RateLimitMiddleware(BaseHTTPMiddleware):
    """Redis-backed fixed-window rate limiting middleware across API endpoints."""

    async def dispatch(self, request: Request, call_next):
        settings = get_settings()
        if not settings.rate_limit_enabled:
            return await call_next(request)

        rule = _select_rule(request.method, request.url.path, settings, request)
        if rule is None:
            return await call_next(request)

        bucket, limit, window_seconds, subject = rule
        rl_key = f"spark:rl:{bucket}:{subject}"
        count, reset_at = get_cache_store().incr_window(rl_key, window_seconds)
        remaining = max(0, limit - count)
        headers = {
            "X-RateLimit-Limit": str(limit),
            "X-RateLimit-Remaining": str(remaining),
            "X-RateLimit-Reset": str(reset_at),
            "X-RateLimit-Policy": f"{limit};w={window_seconds}",
        }

        if count > limit:
            retry_after = max(1, reset_at - int(time.time()))
            headers["Retry-After"] = str(retry_after)
            return JSONResponse(
                status_code=429,
                content={
                    "detail": (
                        f"Rate limit exceeded for {bucket}. "
                        f"Please retry in {retry_after} seconds."
                    )
                },
                headers=headers,
            )

        response = await call_next(request)
        for key, val in headers.items():
            response.headers[key] = val
        return response
