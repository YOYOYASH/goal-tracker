from __future__ import annotations

import json
import os
from functools import lru_cache
from pathlib import Path
from typing import Annotated, Any, List

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent.parent
PROD_FRONTEND_URL = "https://goal-tracker-xi-eight.vercel.app"
PROD_BACKEND_URL = "https://goal-tracker-5qvy.onrender.com"


def _default_frontend_url() -> str:
    if os.getenv("RENDER") or os.getenv("RENDER_EXTERNAL_URL"):
        return PROD_FRONTEND_URL
    return "http://localhost:5173"


def _default_google_redirect_uri() -> str:
    render_url = os.getenv("RENDER_EXTERNAL_URL")
    if render_url:
        return f"{render_url.rstrip('/')}/api/integrations/gcal/callback"
    if os.getenv("RENDER"):
        return f"{PROD_BACKEND_URL}/api/integrations/gcal/callback"
    return "http://localhost:8000/api/integrations/gcal/callback"


class Settings(BaseSettings):
    """Application configuration loaded from environment variables or .env."""

    model_config = SettingsConfigDict(
        env_file=str(BASE_DIR / ".env"),
        env_file_encoding="utf-8",
        extra="ignore",
    )

    app_name: str = "SPARK Goal & Time-Blocking API"
    app_env: str = "development"
    api_prefix: str = "/api"
    frontend_url: str = Field(default_factory=_default_frontend_url)
    cors_origins: Annotated[List[str], NoDecode] = Field(
        default_factory=lambda: [
            "http://localhost:5173",
            "http://127.0.0.1:5173",
            PROD_FRONTEND_URL,
        ]
    )

    # Database: SQLite by default, swap DATABASE_URL for PostgreSQL
    database_url: str = f"sqlite:///{(BASE_DIR / 'data' / 'spark.db').as_posix()}"
    backup_dir: str = str(BASE_DIR / "backups")
    backup_retention_count: int = 14
    backup_interval_hours: int = 24

    # Upstash Redis caching & rate limiting (supports rediss:// URL or Upstash REST credentials)
    redis_url: str | None = None
    upstash_redis_url: str | None = None
    upstash_redis_rest_url: str | None = None
    upstash_redis_rest_token: str | None = None
    cache_enabled: bool = True
    cache_user_ttl_seconds: int = 300
    cache_workspace_ttl_seconds: int = 180
    cache_share_ttl_seconds: int = 45

    rate_limit_enabled: bool = True
    rate_limit_default_requests: int = 120
    rate_limit_default_window_seconds: int = 60
    rate_limit_auth_requests: int = 20
    rate_limit_auth_window_seconds: int = 60
    rate_limit_coach_requests: int = 15
    rate_limit_coach_window_seconds: int = 60
    rate_limit_sync_requests: int = 10
    rate_limit_sync_window_seconds: int = 60
    rate_limit_share_requests: int = 20
    rate_limit_share_window_seconds: int = 60

    # Security & AES-256 Encryption
    jwt_secret_key: str = "spark-dev-jwt-secret-change-in-production-32bytes!"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60 * 12
    refresh_token_expire_days: int = 14
    encryption_key: str = "spark-dev-aes256-master-key-change-in-production"

    # Optional server-level LLM defaults (users can also BYOK in Settings)
    default_llm_provider: str | None = None
    default_llm_api_key: str | None = None
    default_llm_model: str | None = None
    default_llm_base_url: str | None = None

    # Google Calendar OAuth 2.0 (optional; ICS fallback works without these)
    google_client_id: str | None = None
    google_client_secret: str | None = None
    google_redirect_uri: str = Field(default_factory=_default_google_redirect_uri)
    gcal_sync_interval_minutes: int = 15

    # Optional Notification Hooks (V2)
    smtp_host: str | None = None
    smtp_port: int = 587
    smtp_user: str | None = None
    smtp_password: str | None = None
    smtp_from: str | None = None
    vapid_public_key: str | None = None
    vapid_private_key: str | None = None
    vapid_subject: str | None = None

    @field_validator("frontend_url", mode="before")
    @classmethod
    def strip_frontend_slash(cls, v: Any) -> str:
        return str(v or _default_frontend_url()).strip().rstrip("/")

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, v: Any) -> List[str]:
        if isinstance(v, str):
            raw = v.strip()
            if not raw:
                items = []
            elif raw.startswith("["):
                try:
                    parsed = json.loads(raw)
                    items = [str(part).strip() for part in parsed] if isinstance(parsed, list) else [str(parsed)]
                except json.JSONDecodeError:
                    inner = raw.strip("[]")
                    items = [
                        part.strip().strip("\"'")
                        for part in inner.split(",")
                        if part.strip().strip("\"'")
                    ]
            else:
                items = [
                    part.strip().strip("\"'")
                    for part in raw.split(",")
                    if part.strip().strip("\"'")
                ]
        elif isinstance(v, list):
            items = [str(part).strip() for part in v if str(part).strip()]
        else:
            items = []

        normalized = [item.rstrip("/") for item in items if item]
        if PROD_FRONTEND_URL not in normalized:
            normalized.append(PROD_FRONTEND_URL)
        return normalized

    @property
    def resolved_redis_url(self) -> str | None:
        raw = (self.redis_url or self.upstash_redis_url or "").strip()
        return raw or None

    @field_validator("database_url", mode="before")
    @classmethod
    def normalize_database_url(cls, v: Any) -> str:
        url = str(v).strip()
        if url.startswith("postgres://"):
            return "postgresql+psycopg://" + url[len("postgres://") :]
        if url.startswith("postgresql://"):
            return "postgresql+psycopg://" + url[len("postgresql://") :]
        return url


@lru_cache
def get_settings() -> Settings:
    return Settings()
