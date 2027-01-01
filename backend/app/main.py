from __future__ import annotations

import asyncio
from contextlib import asynccontextmanager
from datetime import datetime, timedelta, timezone

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware
from sqlalchemy import inspect, text

from app.api.routes import auth, coach, integrations, planning, reviews, seasons
from app.core.config import get_settings
from app.core.rate_limit import RateLimitMiddleware
from app.db.base import Base
from app.db.session import SessionLocal, engine
from app.models.integrations import UserIntegrationSettings
from app.models.user import User
from app.services.backups import run_rolling_backup
from app.services.cache import get_cache_store
from app.services.gcal import sync_calendar_for_user


async def _background_scheduler_loop(stop_event: asyncio.Event) -> None:
    """In-process scheduler for 24h rolling backups and periodic Google Calendar sync."""
    settings = get_settings()
    last_backup_at = datetime.now(timezone.utc) - timedelta(hours=settings.backup_interval_hours)
    last_gcal_sync_at = datetime.now(timezone.utc)

    while not stop_event.is_set():
        now = datetime.now(timezone.utc)
        if (now - last_backup_at) >= timedelta(hours=settings.backup_interval_hours):
            try:
                await asyncio.to_thread(run_rolling_backup)
            except Exception:
                pass
            last_backup_at = now

        if (now - last_gcal_sync_at) >= timedelta(minutes=settings.gcal_sync_interval_minutes):
            db = SessionLocal()
            try:
                connected_rows = (
                    db.query(UserIntegrationSettings)
                    .filter(
                        (UserIntegrationSettings.gcal_connected.is_(True))
                        | (UserIntegrationSettings.gcal_ics_url.is_not(None))
                    )
                    .all()
                )
                for row in connected_rows:
                    user = db.query(User).filter(User.id == row.user_id).first()
                    if user:
                        try:
                            await sync_calendar_for_user(db, user, row)
                        except Exception:
                            pass
            finally:
                db.close()
            last_gcal_sync_at = now

        try:
            await asyncio.wait_for(stop_event.wait(), timeout=60.0)
        except asyncio.TimeoutError:
            continue


def _ensure_schema_upgrades() -> None:
    """Safely add additive columns on existing local databases if Alembic hasn't been run."""
    insp = inspect(engine)
    if "support_areas" in insp.get_table_names():
        cols = {c["name"] for c in insp.get_columns("support_areas")}
        if "description" not in cols:
            with engine.begin() as conn:
                conn.execute(
                    text(
                        "ALTER TABLE support_areas ADD COLUMN description VARCHAR(255) NOT NULL DEFAULT ''"
                    )
                )


@asynccontextmanager
async def lifespan(_app: FastAPI):
    Base.metadata.create_all(bind=engine)
    _ensure_schema_upgrades()
    stop_event = asyncio.Event()
    scheduler_task = asyncio.create_task(_background_scheduler_loop(stop_event))
    try:
        yield
    finally:
        stop_event.set()
        await scheduler_task


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(
        title=settings.app_name,
        version="1.0.0",
        lifespan=lifespan,
    )

    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_origin_regex=r"^https://goal-tracker(?:-[a-z0-9-]+)?\.vercel\.app$",
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    @app.get("/", tags=["health"])
    def root_health():
        return {"status": "ok", "service": settings.app_name}

    @app.get(f"{settings.api_prefix}/health", tags=["health"])
    def health():
        return {
            "status": "ok",
            "service": settings.app_name,
            "cache": get_cache_store().health_status(),
        }

    app.include_router(auth.router, prefix=settings.api_prefix)
    app.include_router(seasons.router, prefix=settings.api_prefix)
    app.include_router(planning.router, prefix=settings.api_prefix)
    app.include_router(reviews.router, prefix=settings.api_prefix)
    app.include_router(coach.router, prefix=settings.api_prefix)
    app.include_router(integrations.router, prefix=settings.api_prefix)

    return app


app = create_app()
