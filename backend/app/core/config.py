from __future__ import annotations

from functools import lru_cache
from pathlib import Path
from typing import List

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict


BASE_DIR = Path(__file__).resolve().parent.parent.parent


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
    frontend_url: str = "http://localhost:5173"
    cors_origins: List[str] = Field(
        default_factory=lambda: ["http://localhost:5173", "http://127.0.0.1:5173"]
    )

    # Database: SQLite by default, swap DATABASE_URL for PostgreSQL
    database_url: str = f"sqlite:///{(BASE_DIR / 'data' / 'spark.db').as_posix()}"
    backup_dir: str = str(BASE_DIR / "backups")
    backup_retention_count: int = 14
    backup_interval_hours: int = 24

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
    google_redirect_uri: str = "http://localhost:8000/api/integrations/gcal/callback"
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


@lru_cache
def get_settings() -> Settings:
    return Settings()
