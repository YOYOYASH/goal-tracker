from __future__ import annotations

from pathlib import Path
from typing import Any, Dict, Generator
from urllib.parse import urlparse

from sqlalchemy import create_engine, event
from sqlalchemy.orm import Session, sessionmaker

from app.core.config import get_settings


def _prepare_sqlite_dir(database_url: str) -> None:
    if database_url.startswith("sqlite:///"):
        raw_path = database_url[len("sqlite:///"):]
        if raw_path != ":memory:":
            Path(raw_path).parent.mkdir(parents=True, exist_ok=True)


def build_postgres_connect_args(database_url: str) -> Dict[str, Any]:
    """Build psycopg3 connect_args compatible with Supabase PgBouncer (port 6543) & SSL."""
    args: Dict[str, Any] = {
        # Disable server-side prepared statements so Supabase Transaction Pooler (PgBouncer) works
        "prepare_threshold": None,
    }
    parsed = urlparse(database_url)
    host = (parsed.hostname or "").lower()
    is_local = host in ("localhost", "127.0.0.1", "::1", "postgres", "db", "")
    if not is_local and "sslmode=" not in (parsed.query or "").lower():
        args["sslmode"] = "require"
    return args


def build_engine(database_url: str | None = None):
    settings = get_settings()
    url = database_url or settings.database_url
    _prepare_sqlite_dir(url)

    connect_args: Dict[str, Any] = {}
    engine_kwargs: Dict[str, Any] = {
        "pool_pre_ping": True,
        "future": True,
    }

    if url.startswith("sqlite"):
        connect_args["check_same_thread"] = False
    else:
        connect_args.update(build_postgres_connect_args(url))
        engine_kwargs.update(
            {
                "pool_size": 5,
                "max_overflow": 10,
                "pool_recycle": 300,
            }
        )

    eng = create_engine(
        url,
        connect_args=connect_args,
        **engine_kwargs,
    )

    if url.startswith("sqlite"):
        @event.listens_for(eng, "connect")
        def _set_sqlite_pragmas(dbapi_connection, _connection_record):
            cursor = dbapi_connection.cursor()
            cursor.execute("PRAGMA foreign_keys=ON;")
            cursor.execute("PRAGMA journal_mode=WAL;")
            cursor.execute("PRAGMA busy_timeout=5000;")
            cursor.close()

    return eng


engine = build_engine()
SessionLocal = sessionmaker(bind=engine, autoflush=False, autocommit=False, expire_on_commit=False)


def get_db() -> Generator[Session, None, None]:
    """FastAPI dependency yielding a database session."""
    db = SessionLocal()
    try:
        yield db
    finally:
        db.close()
