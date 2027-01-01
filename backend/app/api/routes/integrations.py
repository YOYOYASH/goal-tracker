from __future__ import annotations

import csv
import io
import json
import re
import uuid
from datetime import datetime, timedelta, timezone
from typing import List

import jwt
from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response, status
from fastapi.responses import RedirectResponse
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import create_access_token, decode_token, encrypt_secret
from app.db.session import get_db
from app.models.goal import Goal, SupportArea
from app.models.integrations import (
    UserIntegrationSettings,
    WebhookDelivery,
    WebhookSubscription,
)
from app.models.planning import BlockSeries, Task, TimeBlock
from app.models.season import Season, WeeklyReview
from app.models.user import User
from app.schemas.integrations import (
    IntegrationSettingsOut,
    IntegrationSettingsUpdate,
    WebhookCreate,
    WebhookDeliveryOut,
    WebhookOut,
    WebhookUpdate,
)
from app.services.backups import run_rolling_backup
from app.services.cache import bump_user_namespace, cached_user_fetch
from app.services.gcal import (
    build_gcal_auth_url,
    exchange_gcal_code,
    is_gcal_oauth_configured,
    sync_calendar_for_user,
)
from app.services.seed import ensure_integration_settings

router = APIRouter(tags=["integrations-and-exports"])


def _serialize_settings(row: UserIntegrationSettings) -> IntegrationSettingsOut:
    cfg = get_settings()
    try:
        overlays = json.loads(row.gcal_overlay_calendar_ids or '["primary"]')
    except json.JSONDecodeError:
        overlays = ["primary"]

    return IntegrationSettingsOut(
        llm_provider=row.llm_provider,
        llm_model=row.llm_model,
        llm_base_url=row.llm_base_url,
        has_llm_key=bool(row.llm_api_key_encrypted),
        server_default_llm_available=bool(cfg.default_llm_provider and cfg.default_llm_api_key),
        gcal_connected=row.gcal_connected,
        gcal_oauth_configured=is_gcal_oauth_configured(),
        gcal_spark_calendar_id=row.gcal_spark_calendar_id,
        gcal_overlay_calendar_ids=overlays,
        gcal_ics_url=row.gcal_ics_url,
        gcal_last_synced_at=row.gcal_last_synced_at,
        email_reminders_enabled=row.email_reminders_enabled,
        has_push_subscription=bool(row.push_subscription_json),
    )


@router.get("/integrations/settings", response_model=IntegrationSettingsOut)
def get_integration_settings(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        row = ensure_integration_settings(db, current_user)
        db.commit()
        return _serialize_settings(row)

    return cached_user_fetch(
        current_user.id,
        ("settings",),
        "integration_settings",
        ttl,
        _load,
        schema=IntegrationSettingsOut,
        response=response,
    )


@router.patch("/integrations/settings", response_model=IntegrationSettingsOut)
def update_integration_settings(
    payload: IntegrationSettingsUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = ensure_integration_settings(db, current_user)
    if payload.llm_provider is not None:
        row.llm_provider = payload.llm_provider
    if payload.llm_model is not None:
        row.llm_model = payload.llm_model.strip() or None
    if payload.llm_base_url is not None:
        row.llm_base_url = payload.llm_base_url.strip() or None
    if payload.clear_llm_key:
        row.llm_api_key_encrypted = None
    elif payload.llm_api_key:
        row.llm_api_key_encrypted = encrypt_secret(payload.llm_api_key.strip())

    if payload.gcal_spark_calendar_id is not None:
        row.gcal_spark_calendar_id = payload.gcal_spark_calendar_id.strip() or None
    if payload.gcal_overlay_calendar_ids is not None:
        row.gcal_overlay_calendar_ids = json.dumps(payload.gcal_overlay_calendar_ids)
    if payload.gcal_ics_url is not None:
        row.gcal_ics_url = payload.gcal_ics_url.strip() or None
    if payload.email_reminders_enabled is not None:
        row.email_reminders_enabled = payload.email_reminders_enabled
    if payload.push_subscription_json is not None:
        row.push_subscription_json = encrypt_secret(payload.push_subscription_json)

    db.commit()
    db.refresh(row)
    bump_user_namespace(current_user.id, "settings")
    return _serialize_settings(row)


# ---- GOOGLE CALENDAR OAUTH & TWO-WAY SYNC ----


def _resolve_oauth_urls(request: Request) -> tuple[str, str]:
    """Resolve callback redirect_uri and originating frontend_url for OAuth state."""
    cfg = get_settings()
    redirect_uri = cfg.google_redirect_uri
    host = request.headers.get("x-forwarded-host") or request.headers.get("host") or ""
    proto = request.headers.get("x-forwarded-proto") or request.url.scheme or "https"
    if (
        redirect_uri.startswith("http://localhost")
        and host
        and not host.startswith("localhost")
        and not host.startswith("127.0.0.1")
    ):
        redirect_uri = f"{proto}://{host}{cfg.api_prefix}/integrations/gcal/callback"

    frontend_origin = cfg.frontend_url
    origin_hdr = (request.headers.get("origin") or "").strip().rstrip("/")
    if origin_hdr and (
        origin_hdr in cfg.cors_origins
        or re.match(r"^https://goal-tracker(?:-[a-z0-9-]+)?\.vercel\.app$", origin_hdr)
    ):
        frontend_origin = origin_hdr

    return redirect_uri, frontend_origin


@router.get("/integrations/gcal/auth-url")
def get_gcal_auth_url(request: Request, current_user: User = Depends(get_current_user)):
    if not is_gcal_oauth_configured():
        raise HTTPException(
            status_code=400,
            detail="Google OAuth is not configured on the server (set GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET), or use an ICS feed URL fallback.",
        )
    redirect_uri, frontend_origin = _resolve_oauth_urls(request)
    state_token = create_access_token(
        str(current_user.id),
        extra={
            "purpose": "gcal_oauth",
            "redirect_uri": redirect_uri,
            "frontend_origin": frontend_origin,
        },
    )
    return {"auth_url": build_gcal_auth_url(state_token, redirect_uri=redirect_uri)}


@router.get("/integrations/gcal/callback")
async def gcal_oauth_callback(
    code: str = Query(...),
    state: str = Query(...),
    db: Session = Depends(get_db),
):
    cfg = get_settings()
    try:
        claims = decode_token(state)
    except jwt.InvalidTokenError:
        raise HTTPException(status_code=400, detail="Invalid OAuth state token")
    if claims.get("purpose") != "gcal_oauth":
        raise HTTPException(status_code=400, detail="Invalid OAuth state purpose")

    user_id = uuid.UUID(str(claims["sub"]))
    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(status_code=404, detail="User not found")

    redirect_uri = claims.get("redirect_uri") or cfg.google_redirect_uri
    frontend_origin = (claims.get("frontend_origin") or cfg.frontend_url).rstrip("/")

    tokens = await exchange_gcal_code(code, redirect_uri=redirect_uri)
    row = ensure_integration_settings(db, user)
    access_token = tokens.get("access_token")
    refresh_token = tokens.get("refresh_token")
    expires_in = int(tokens.get("expires_in", 3600))

    if access_token:
        row.gcal_access_token_encrypted = encrypt_secret(access_token)
    if refresh_token:
        row.gcal_refresh_token_encrypted = encrypt_secret(refresh_token)
    row.gcal_token_expires_at = datetime.now(timezone.utc) + timedelta(seconds=expires_in)
    row.gcal_connected = True
    db.commit()

    await sync_calendar_for_user(db, user, row)
    return RedirectResponse(url=f"{frontend_origin}/settings?gcal=connected")


@router.post("/integrations/gcal/sync")
async def trigger_gcal_sync(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = ensure_integration_settings(db, current_user)
    if not row.gcal_connected and not row.gcal_ics_url:
        raise HTTPException(
            status_code=400,
            detail="Neither Google Calendar OAuth nor an ICS feed URL is configured.",
        )
    return await sync_calendar_for_user(db, current_user, row)


@router.post("/integrations/gcal/disconnect", response_model=IntegrationSettingsOut)
def disconnect_gcal(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    row = ensure_integration_settings(db, current_user)
    row.gcal_connected = False
    row.gcal_access_token_encrypted = None
    row.gcal_refresh_token_encrypted = None
    row.gcal_token_expires_at = None
    row.gcal_sync_token = None
    db.commit()
    db.refresh(row)
    bump_user_namespace(current_user.id, "settings")
    return _serialize_settings(row)


# ---- OPEN DATA EXPORTS (JSON & CSV) ----


@router.get("/exports/json")
def export_user_data_json(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    seasons = (
        db.query(Season)
        .options(selectinload(Season.goals).selectinload(Goal.roadblock_plans), selectinload(Season.weekly_reviews))
        .filter(Season.user_id == current_user.id)
        .all()
    )
    support_areas = db.query(SupportArea).filter(SupportArea.user_id == current_user.id).all()
    tasks = db.query(Task).filter(Task.user_id == current_user.id).all()
    series = db.query(BlockSeries).filter(BlockSeries.user_id == current_user.id).all()
    blocks = (
        db.query(TimeBlock)
        .filter(TimeBlock.user_id == current_user.id)
        .order_by(TimeBlock.start_time.asc())
        .all()
    )

    payload = {
        "exported_at": datetime.now(timezone.utc).isoformat(),
        "user": {
            "id": str(current_user.id),
            "email": current_user.email,
            "full_name": current_user.full_name,
            "timezone": current_user.timezone,
        },
        "support_areas": [
            {"id": str(a.id), "name": a.name, "color_hex": a.color_hex} for a in support_areas
        ],
        "seasons": [
            {
                "id": str(s.id),
                "title": s.title,
                "start_date": s.start_date.isoformat(),
                "end_date": s.end_date.isoformat(),
                "is_active": s.is_active,
                "goals": [
                    {
                        "id": str(g.id),
                        "title": g.title,
                        "approach_statement": g.approach_statement,
                        "wish_statement": g.wish_statement,
                        "outcome_vision": g.outcome_vision,
                        "target_weekly_blocks": g.target_weekly_blocks,
                        "default_block_duration_mins": g.default_block_duration_mins,
                        "finish_line_date": g.finish_line_date.isoformat(),
                        "color_hex": g.color_hex,
                        "status": g.status.value,
                        "roadblock_plans": [
                            {
                                "id": str(rb.id),
                                "obstacle_trigger": rb.obstacle_trigger,
                                "fallback_action": rb.fallback_action,
                                "fallback_duration_mins": rb.fallback_duration_mins,
                            }
                            for rb in g.roadblock_plans
                        ],
                    }
                    for g in s.goals
                ],
                "weekly_reviews": [
                    {
                        "week_number": r.week_number,
                        "consistency_score": r.consistency_score,
                        "friction_summary": r.friction_summary,
                        "adjustment_plan": r.adjustment_plan,
                        "is_submitted": r.is_submitted,
                    }
                    for r in s.weekly_reviews
                ],
            }
            for s in seasons
        ],
        "tasks": [
            {
                "id": str(t.id),
                "title": t.title,
                "goal_id": str(t.goal_id) if t.goal_id else None,
                "support_area_id": str(t.support_area_id) if t.support_area_id else None,
                "estimated_minutes": t.estimated_minutes,
                "energy_level": t.energy_level.value,
                "is_completed": t.is_completed,
            }
            for t in tasks
        ],
        "block_series": [
            {
                "id": str(bs.id),
                "title": bs.title,
                "days_of_week": json.loads(bs.days_of_week),
                "local_start_time": bs.local_start_time,
                "duration_mins": bs.duration_mins,
                "energy_level": bs.energy_level.value,
            }
            for bs in series
        ],
        "time_blocks": [
            {
                "id": str(b.id),
                "title": b.title,
                "goal_id": str(b.goal_id) if b.goal_id else None,
                "support_area_id": str(b.support_area_id) if b.support_area_id else None,
                "start_time": b.start_time.isoformat(),
                "end_time": b.end_time.isoformat(),
                "energy_level": b.energy_level.value,
                "state": b.state.value,
                "is_fallback": b.is_fallback,
                "skip_reason": b.skip_reason.value if b.skip_reason else None,
                "where_statement": b.where_statement,
                "what_statement": b.what_statement,
            }
            for b in blocks
        ],
    }
    return Response(
        content=json.dumps(payload, indent=2),
        media_type="application/json",
        headers={"Content-Disposition": 'attachment; filename="spark-export.json"'},
    )


@router.get("/exports/csv")
def export_time_blocks_csv(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    blocks = (
        db.query(TimeBlock)
        .filter(TimeBlock.user_id == current_user.id)
        .order_by(TimeBlock.start_time.asc())
        .all()
    )
    goals = {
        g.id: g.title
        for g in db.query(Goal).join(Season).filter(Season.user_id == current_user.id).all()
    }
    areas = {
        a.id: a.name
        for a in db.query(SupportArea).filter(SupportArea.user_id == current_user.id).all()
    }

    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(
        [
            "block_id",
            "title",
            "category_type",
            "category_name",
            "start_time",
            "end_time",
            "duration_mins",
            "energy_level",
            "state",
            "is_fallback",
            "skip_reason",
            "where_statement",
            "what_statement",
        ]
    )
    for b in blocks:
        if b.goal_id:
            cat_type, cat_name = "goal", goals.get(b.goal_id, "")
        elif b.support_area_id:
            cat_type, cat_name = "support_area", areas.get(b.support_area_id, "")
        else:
            cat_type, cat_name = "unassigned", ""
        dur_mins = int((b.end_time - b.start_time).total_seconds() // 60)
        writer.writerow(
            [
                str(b.id),
                b.title,
                cat_type,
                cat_name,
                b.start_time.isoformat(),
                b.end_time.isoformat(),
                dur_mins,
                b.energy_level.value,
                b.state.value,
                str(b.is_fallback).lower(),
                b.skip_reason.value if b.skip_reason else "",
                b.where_statement,
                b.what_statement,
            ]
        )

    return Response(
        content=output.getvalue(),
        media_type="text/csv",
        headers={"Content-Disposition": 'attachment; filename="spark-time-blocks.csv"'},
    )


# ---- WEBHOOKS & ROLLING BACKUPS ----


def _serialize_webhook(w: WebhookSubscription) -> WebhookOut:
    try:
        events = json.loads(w.events_json)
    except json.JSONDecodeError:
        events = []
    return WebhookOut(
        id=w.id,
        name=w.name,
        url=w.url,
        has_secret=bool(w.secret_encrypted),
        events=events,
        is_active=w.is_active,
        created_at=w.created_at,
    )


@router.get("/webhooks", response_model=List[WebhookOut])
def list_webhooks(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        rows = (
            db.query(WebhookSubscription)
            .filter(WebhookSubscription.user_id == current_user.id)
            .order_by(WebhookSubscription.created_at.desc())
            .all()
        )
        return [_serialize_webhook(r) for r in rows]

    return cached_user_fetch(
        current_user.id,
        ("settings",),
        "webhooks",
        ttl,
        _load,
        schema=List[WebhookOut],
        response=response,
    )


@router.post("/webhooks", response_model=WebhookOut, status_code=status.HTTP_201_CREATED)
def create_webhook(
    payload: WebhookCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = WebhookSubscription(
        user_id=current_user.id,
        name=payload.name.strip(),
        url=payload.url.strip(),
        secret_encrypted=encrypt_secret(payload.secret) if payload.secret else None,
        events_json=json.dumps(payload.events),
    )
    db.add(sub)
    db.commit()
    db.refresh(sub)
    bump_user_namespace(current_user.id, "settings")
    return _serialize_webhook(sub)


@router.patch("/webhooks/{webhook_id}", response_model=WebhookOut)
def update_webhook(
    webhook_id: uuid.UUID,
    payload: WebhookUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = (
        db.query(WebhookSubscription)
        .filter(WebhookSubscription.id == webhook_id, WebhookSubscription.user_id == current_user.id)
        .first()
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook not found")
    if payload.name is not None:
        sub.name = payload.name.strip()
    if payload.url is not None:
        sub.url = payload.url.strip()
    if payload.secret is not None:
        sub.secret_encrypted = encrypt_secret(payload.secret) if payload.secret else None
    if payload.events is not None:
        sub.events_json = json.dumps(payload.events)
    if payload.is_active is not None:
        sub.is_active = payload.is_active
    db.commit()
    db.refresh(sub)
    bump_user_namespace(current_user.id, "settings")
    return _serialize_webhook(sub)


@router.delete("/webhooks/{webhook_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_webhook(
    webhook_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = (
        db.query(WebhookSubscription)
        .filter(WebhookSubscription.id == webhook_id, WebhookSubscription.user_id == current_user.id)
        .first()
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook not found")
    db.delete(sub)
    db.commit()
    bump_user_namespace(current_user.id, "settings")


@router.get("/webhooks/{webhook_id}/deliveries", response_model=List[WebhookDeliveryOut])
def list_webhook_deliveries(
    webhook_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    sub = (
        db.query(WebhookSubscription)
        .filter(WebhookSubscription.id == webhook_id, WebhookSubscription.user_id == current_user.id)
        .first()
    )
    if not sub:
        raise HTTPException(status_code=404, detail="Webhook not found")
    return (
        db.query(WebhookDelivery)
        .filter(WebhookDelivery.subscription_id == sub.id)
        .order_by(WebhookDelivery.created_at.desc())
        .limit(20)
        .all()
    )


@router.post("/backups/run")
def trigger_backup(current_user: User = Depends(get_current_user)):
    return run_rolling_backup()
