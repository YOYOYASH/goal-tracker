from __future__ import annotations

import json
import uuid
from collections import defaultdict
from datetime import datetime, timedelta, timezone
from typing import Dict, List, Optional, Set

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    HTTPException,
    Query,
    Response,
    WebSocket,
    WebSocketDisconnect,
    status,
)
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user, resolve_user_season
from app.core.config import get_settings
from app.core.security import generate_share_token
from app.db.session import get_db
from app.models.enums import BlockState
from app.models.goal import Goal
from app.models.planning import TimeBlock
from app.models.season import BuddyReaction, Season, WeeklyReview
from app.models.user import User
from app.schemas.analytics import (
    BuddyReactionCreate,
    BuddyReactionOut,
    PublicGoalShareOut,
    PublicShareOut,
    TelemetrySummaryOut,
    WeeklyReviewOut,
    WeeklyReviewSaveRequest,
)
from app.services.cache import (
    bump_user_namespace,
    cached_user_fetch,
    get_cached_share,
    invalidate_share,
    set_cached_share,
)
from app.services.recurrence import materialize_series_for_week
from app.services.telemetry import (
    compute_weekly_telemetry,
    get_season_total_weeks,
    get_week_bounds,
    safe_zoneinfo,
)
from app.services.webhooks import dispatch_webhook_event_sync

router = APIRouter(tags=["telemetry-reviews-and-sharing"])

ALLOWED_REACTION_EMOJIS = {"🔥", "👏", "💪", "🚀", "❤️", "⭐"}


class ShareConnectionManager:
    """In-memory WebSocket hub for real-time Buddy Reaction updates per share_token."""

    def __init__(self) -> None:
        self._rooms: Dict[str, Set[WebSocket]] = defaultdict(set)

    async def connect(self, token: str, websocket: WebSocket) -> None:
        await websocket.accept()
        self._rooms[token].add(websocket)

    def disconnect(self, token: str, websocket: WebSocket) -> None:
        if token in self._rooms:
            self._rooms[token].discard(websocket)
            if not self._rooms[token]:
                self._rooms.pop(token, None)

    async def broadcast(self, token: str, payload: dict) -> None:
        sockets = list(self._rooms.get(token, set()))
        for ws in sockets:
            try:
                await ws.send_json(payload)
            except Exception:
                self.disconnect(token, ws)


share_ws_manager = ShareConnectionManager()


def _serialize_review(review: WeeklyReview) -> WeeklyReviewOut:
    try:
        snapshot = json.loads(review.goal_health_snapshot or "[]")
    except json.JSONDecodeError:
        snapshot = []
    return WeeklyReviewOut(
        id=review.id,
        season_id=review.season_id,
        week_number=review.week_number,
        week_start_date=review.week_start_date,
        week_end_date=review.week_end_date,
        consistency_score=review.consistency_score,
        planned_blocks_count=review.planned_blocks_count,
        completed_blocks_count=review.completed_blocks_count,
        fallback_completed_count=review.fallback_completed_count,
        skipped_blocks_count=review.skipped_blocks_count,
        goal_health_snapshot=snapshot,
        friction_summary=review.friction_summary,
        adjustment_plan=review.adjustment_plan,
        is_submitted=review.is_submitted,
        submitted_at=review.submitted_at,
        share_token=review.share_token,
        share_enabled=review.share_enabled,
        created_at=review.created_at,
    )


@router.get("/telemetry/weekly", response_model=TelemetrySummaryOut)
def get_weekly_telemetry(
    response: Response,
    season_id: Optional[uuid.UUID] = Query(default=None),
    week_number: Optional[int] = Query(default=None, ge=1, le=12),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        season = resolve_user_season(db, current_user, season_id)
        return compute_weekly_telemetry(db, current_user, season, week_number=week_number)

    return cached_user_fetch(
        current_user.id,
        ("goals", "planning"),
        f"telemetry_weekly:{season_id or 'active'}:{week_number or 'cur'}",
        ttl,
        _load,
        schema=TelemetrySummaryOut,
        response=response,
    )


@router.get("/reviews", response_model=List[WeeklyReviewOut])
def list_weekly_reviews(
    response: Response,
    season_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        season = resolve_user_season(db, current_user, season_id)
        rows = (
            db.query(WeeklyReview)
            .filter(WeeklyReview.season_id == season.id)
            .order_by(WeeklyReview.week_number.desc())
            .all()
        )
        return [_serialize_review(r) for r in rows]

    return cached_user_fetch(
        current_user.id,
        ("goals", "planning"),
        f"reviews:{season_id or 'active'}",
        ttl,
        _load,
        schema=List[WeeklyReviewOut],
        response=response,
    )


@router.get("/reviews/{week_number}", response_model=WeeklyReviewOut)
def get_or_preview_weekly_review(
    week_number: int,
    season_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if week_number < 1 or week_number > 12:
        raise HTTPException(status_code=400, detail="week_number must be between 1 and 12")
    season = resolve_user_season(db, current_user, season_id)
    existing = (
        db.query(WeeklyReview)
        .filter(WeeklyReview.season_id == season.id, WeeklyReview.week_number == week_number)
        .first()
    )
    telemetry = compute_weekly_telemetry(db, current_user, season, week_number=week_number)

    if existing and existing.is_submitted:
        return _serialize_review(existing)

    if existing:
        existing.consistency_score = telemetry.consistency_score
        existing.planned_blocks_count = telemetry.planned_blocks
        existing.completed_blocks_count = telemetry.completed_blocks
        existing.fallback_completed_count = telemetry.fallback_completed_blocks
        existing.skipped_blocks_count = telemetry.skipped_blocks
        existing.goal_health_snapshot = json.dumps(
            [g.model_dump(mode="json") for g in telemetry.goals]
        )
        db.commit()
        db.refresh(existing)
        bump_user_namespace(current_user.id, "planning")
        return _serialize_review(existing)

    draft = WeeklyReview(
        season_id=season.id,
        week_number=week_number,
        week_start_date=telemetry.week_start_date,
        week_end_date=telemetry.week_end_date,
        consistency_score=telemetry.consistency_score,
        planned_blocks_count=telemetry.planned_blocks,
        completed_blocks_count=telemetry.completed_blocks,
        fallback_completed_count=telemetry.fallback_completed_blocks,
        skipped_blocks_count=telemetry.skipped_blocks,
        goal_health_snapshot=json.dumps([g.model_dump(mode="json") for g in telemetry.goals]),
    )
    db.add(draft)
    db.commit()
    db.refresh(draft)
    bump_user_namespace(current_user.id, "planning")
    return _serialize_review(draft)


@router.put("/reviews/{week_number}", response_model=WeeklyReviewOut)
def save_or_submit_weekly_review(
    week_number: int,
    payload: WeeklyReviewSaveRequest,
    background_tasks: BackgroundTasks,
    season_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    if week_number < 1 or week_number > 12:
        raise HTTPException(status_code=400, detail="week_number must be between 1 and 12")
    season = resolve_user_season(db, current_user, season_id)

    # 1) Goal Health Audit updates
    if payload.goal_statuses:
        goals = (
            db.query(Goal)
            .filter(Goal.season_id == season.id)
            .all()
        )
        for g in goals:
            if str(g.id) in payload.goal_statuses:
                g.status = payload.goal_statuses[str(g.id)]
        db.flush()

    # 2) Calendar Cleanse (Step 5)
    _, week_start_date, _, week_start_utc, week_end_utc = get_week_bounds(
        season, week_number, current_user.timezone
    )
    if payload.clear_orphan_blocks:
        now_utc = datetime.now(timezone.utc)
        cutoff = min(now_utc, week_end_utc)
        stale_planned = (
            db.query(TimeBlock)
            .filter(
                TimeBlock.user_id == current_user.id,
                TimeBlock.state == BlockState.PLANNED,
                TimeBlock.start_time >= week_start_utc,
                TimeBlock.end_time <= cutoff,
            )
            .all()
        )
        for b in stale_planned:
            db.delete(b)

        orphans = (
            db.query(TimeBlock)
            .filter(
                TimeBlock.user_id == current_user.id,
                TimeBlock.goal_id.is_(None),
                TimeBlock.support_area_id.is_(None),
                TimeBlock.state == BlockState.PLANNED,
            )
            .all()
        )
        for b in orphans:
            db.delete(b)
        db.flush()

    if payload.prepopulate_next_week:
        materialize_series_for_week(db, current_user, week_start_date + timedelta(days=7))

    telemetry = compute_weekly_telemetry(db, current_user, season, week_number=week_number)
    review = (
        db.query(WeeklyReview)
        .filter(WeeklyReview.season_id == season.id, WeeklyReview.week_number == week_number)
        .first()
    )
    if not review:
        review = WeeklyReview(
            season_id=season.id,
            week_number=week_number,
            week_start_date=telemetry.week_start_date,
            week_end_date=telemetry.week_end_date,
        )
        db.add(review)

    review.consistency_score = telemetry.consistency_score
    review.planned_blocks_count = telemetry.planned_blocks
    review.completed_blocks_count = telemetry.completed_blocks
    review.fallback_completed_count = telemetry.fallback_completed_blocks
    review.skipped_blocks_count = telemetry.skipped_blocks
    review.goal_health_snapshot = json.dumps(
        [g.model_dump(mode="json") for g in telemetry.goals]
    )
    review.friction_summary = payload.friction_summary.strip()
    review.adjustment_plan = payload.adjustment_plan.strip()

    if payload.submit:
        review.is_submitted = True
        review.submitted_at = datetime.now(timezone.utc)
        if not review.share_token:
            review.share_token = generate_share_token()
            review.share_enabled = True

    db.commit()
    db.refresh(review)
    bump_user_namespace(current_user.id, "goals", "planning")
    invalidate_share(season.share_token)
    invalidate_share(review.share_token)

    if payload.submit:
        background_tasks.add_task(
            dispatch_webhook_event_sync,
            current_user.id,
            "weekly_review.submitted",
            {
                "season_id": str(season.id),
                "week_number": week_number,
                "consistency_score": review.consistency_score,
                "completed_blocks": review.completed_blocks_count,
                "fallback_completed_blocks": review.fallback_completed_count,
                "skipped_blocks": review.skipped_blocks_count,
            },
        )
    return _serialize_review(review)


@router.post("/reviews/{week_number}/share", response_model=WeeklyReviewOut)
def toggle_review_share(
    week_number: int,
    enable: bool = True,
    regenerate: bool = False,
    season_id: Optional[uuid.UUID] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    season = resolve_user_season(db, current_user, season_id)
    review = (
        db.query(WeeklyReview)
        .filter(WeeklyReview.season_id == season.id, WeeklyReview.week_number == week_number)
        .first()
    )
    if not review:
        raise HTTPException(status_code=404, detail="WeeklyReview not found")

    old_token = review.share_token
    if enable and (not review.share_token or regenerate):
        review.share_token = generate_share_token()
    elif not enable and regenerate:
        review.share_token = None
    review.share_enabled = enable
    db.commit()
    db.refresh(review)
    bump_user_namespace(current_user.id, "planning")
    invalidate_share(old_token)
    invalidate_share(review.share_token)
    return _serialize_review(review)


@router.get("/seasons/{season_id}/reactions", response_model=List[BuddyReactionOut])
def list_season_reactions(
    season_id: uuid.UUID,
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        season = (
            db.query(Season)
            .filter(Season.id == season_id, Season.user_id == current_user.id)
            .first()
        )
        if not season:
            raise HTTPException(status_code=404, detail="Season not found")
        return (
            db.query(BuddyReaction)
            .filter(BuddyReaction.season_id == season.id)
            .order_by(BuddyReaction.created_at.desc())
            .limit(50)
            .all()
        )

    return cached_user_fetch(
        current_user.id,
        ("planning",),
        f"reactions:{season_id}",
        ttl,
        _load,
        schema=List[BuddyReactionOut],
        response=response,
    )


# ---- UNAUTHENTICATED PUBLIC BUDDY SHARE LINKS ----


def _resolve_share_target(db: Session, share_token: str):
    season = (
        db.query(Season)
        .options(selectinload(Season.user), selectinload(Season.goals))
        .filter(Season.share_token == share_token, Season.share_enabled.is_(True))
        .first()
    )
    if season:
        return "season", season, None

    review = (
        db.query(WeeklyReview)
        .options(selectinload(WeeklyReview.season).selectinload(Season.user))
        .filter(WeeklyReview.share_token == share_token, WeeklyReview.share_enabled.is_(True))
        .first()
    )
    if review:
        return "weekly_review", review.season, review

    raise HTTPException(status_code=404, detail="Accountability share link is invalid or disabled.")


@router.get("/share/{share_token}", response_model=PublicShareOut)
def get_public_share(share_token: str, response: Response, db: Session = Depends(get_db)):
    cached = get_cached_share(share_token)
    if cached is not None:
        response.headers["X-Cache"] = "HIT"
        return cached

    kind, season, review = _resolve_share_target(db, share_token)
    user = season.user
    total_weeks = get_season_total_weeks(season)

    if kind == "weekly_review" and review is not None:
        week_num = review.week_number
        telemetry = compute_weekly_telemetry(db, user, season, week_number=week_num)
        reactions = (
            db.query(BuddyReaction)
            .filter(
                (BuddyReaction.weekly_review_id == review.id)
                | (BuddyReaction.season_id == season.id)
            )
            .order_by(BuddyReaction.created_at.desc())
            .limit(30)
            .all()
        )
        updated_at = review.submitted_at or review.created_at
    else:
        telemetry = compute_weekly_telemetry(db, user, season)
        week_num = telemetry.week_number
        reactions = (
            db.query(BuddyReaction)
            .filter(BuddyReaction.season_id == season.id)
            .order_by(BuddyReaction.created_at.desc())
            .limit(30)
            .all()
        )
        updated_at = datetime.now(timezone.utc)

    goals = (
        db.query(Goal)
        .filter(Goal.season_id == season.id, Goal.is_archived.is_(False))
        .order_by(Goal.sort_order.asc())
        .all()
    )
    tel_by_id = {g.goal_id: g for g in telemetry.goals}

    public_goals: List[PublicGoalShareOut] = []
    for g in goals:
        t = tel_by_id.get(g.id)
        done = (t.completed_blocks + t.fallback_completed_blocks) if t else 0
        pct = min(100.0, round((done / max(1, g.target_weekly_blocks)) * 100.0, 1))
        public_goals.append(
            PublicGoalShareOut(
                id=g.id,
                title=g.title,
                approach_statement=g.approach_statement,
                color_hex=g.color_hex,
                icon_slug=g.icon_slug,
                status=g.status,
                target_weekly_blocks=g.target_weekly_blocks,
                completed_blocks=done,
                progress_pct=pct,
            )
        )

    owner_first = user.full_name.strip().split()[0] if user.full_name.strip() else "SPARK User"
    out = PublicShareOut(
        share_kind=kind,
        owner_first_name=owner_first,
        season_title=season.title,
        week_number=week_num,
        total_weeks=total_weeks,
        consistency_score=telemetry.consistency_score,
        target_consistency=80.0,
        goals=public_goals,
        reactions=[BuddyReactionOut.model_validate(r) for r in reactions],
        updated_at=updated_at,
    )
    response.headers["X-Cache"] = "MISS"
    return set_cached_share(share_token, out, schema=PublicShareOut)


@router.post(
    "/share/{share_token}/reactions",
    response_model=BuddyReactionOut,
    status_code=status.HTTP_201_CREATED,
)
async def create_buddy_reaction(
    share_token: str,
    payload: BuddyReactionCreate,
    db: Session = Depends(get_db),
):
    kind, season, review = _resolve_share_target(db, share_token)
    if payload.emoji not in ALLOWED_REACTION_EMOJIS:
        raise HTTPException(
            status_code=400,
            detail=f"Unsupported reaction emoji. Choose from: {', '.join(sorted(ALLOWED_REACTION_EMOJIS))}",
        )

    if payload.goal_id:
        goal = (
            db.query(Goal)
            .filter(Goal.id == payload.goal_id, Goal.season_id == season.id)
            .first()
        )
        if not goal:
            raise HTTPException(status_code=404, detail="Goal not found on shared season")

    reaction = BuddyReaction(
        season_id=season.id,
        weekly_review_id=review.id if review else None,
        goal_id=payload.goal_id,
        emoji=payload.emoji,
        sender_name=payload.sender_name.strip(),
        message=payload.message.strip() if payload.message else None,
    )
    db.add(reaction)
    db.commit()
    db.refresh(reaction)
    invalidate_share(share_token)
    bump_user_namespace(season.user_id, "planning")

    out = BuddyReactionOut.model_validate(reaction)
    await share_ws_manager.broadcast(
        share_token,
        {"type": "reaction_added", "reaction": out.model_dump(mode="json")},
    )
    return out


@router.websocket("/ws/share/{share_token}")
async def share_reactions_websocket(websocket: WebSocket, share_token: str):
    await share_ws_manager.connect(share_token, websocket)
    try:
        while True:
            # Keep connection alive; clients may send ping frames/text
            await websocket.receive_text()
    except WebSocketDisconnect:
        share_ws_manager.disconnect(share_token, websocket)
