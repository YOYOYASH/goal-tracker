from __future__ import annotations

import uuid
from datetime import timedelta
from typing import List

from fastapi import APIRouter, Depends, HTTPException, Response, status
from sqlalchemy.orm import Session, selectinload

from app.api.deps import get_current_user
from app.core.config import get_settings
from app.core.security import generate_share_token
from app.db.session import get_db
from app.models.goal import Goal, RoadblockPlan, SupportArea
from app.models.integrations import UserIntegrationSettings
from app.models.season import Season
from app.models.user import User
from app.schemas.season import (
    ApproachFramingRequest,
    ApproachFramingResponse,
    GoalCreate,
    GoalOut,
    GoalUpdate,
    RoadblockPlanIn,
    RoadblockPlanOut,
    SeasonCreate,
    SeasonOut,
    SeasonUpdate,
    SupportAreaCreate,
    SupportAreaOut,
    SupportAreaUpdate,
)
from app.services.ai_coach import suggest_approach_framing_with_llm
from app.services.approach_framing import evaluate_approach_framing_deterministic
from app.services.cache import bump_user_namespace, cached_user_fetch, invalidate_share
from app.services.seed import ensure_default_support_areas
from app.services.telemetry import get_season_total_weeks, get_week_bounds

router = APIRouter(tags=["seasons-and-goals"])


def _serialize_season(season: Season, user_tz: str) -> SeasonOut:
    week_num, _, _, _, _ = get_week_bounds(season, None, user_tz)
    total_weeks = get_season_total_weeks(season)
    return SeasonOut(
        id=season.id,
        title=season.title,
        start_date=season.start_date,
        end_date=season.end_date,
        is_active=season.is_active,
        current_week_number=week_num,
        total_weeks=total_weeks,
        share_token=season.share_token,
        share_enabled=season.share_enabled,
        created_at=season.created_at,
    )


@router.get("/seasons", response_model=List[SeasonOut])
def list_seasons(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        seasons = (
            db.query(Season)
            .filter(Season.user_id == current_user.id)
            .order_by(Season.is_active.desc(), Season.start_date.desc())
            .all()
        )
        return [_serialize_season(s, current_user.timezone) for s in seasons]

    return cached_user_fetch(
        current_user.id,
        ("goals",),
        f"seasons:{current_user.timezone}",
        ttl,
        _load,
        schema=List[SeasonOut],
        response=response,
    )


@router.post("/seasons", response_model=SeasonOut, status_code=status.HTTP_201_CREATED)
def create_season(
    payload: SeasonCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    end_date = payload.end_date or (payload.start_date + timedelta(days=83))
    if end_date < payload.start_date:
        raise HTTPException(status_code=400, detail="end_date must be after start_date")

    if payload.is_active:
        db.query(Season).filter(Season.user_id == current_user.id).update({"is_active": False})

    season = Season(
        user_id=current_user.id,
        title=payload.title.strip(),
        start_date=payload.start_date,
        end_date=end_date,
        is_active=payload.is_active,
    )
    db.add(season)
    db.commit()
    db.refresh(season)
    bump_user_namespace(current_user.id, "goals")
    return _serialize_season(season, current_user.timezone)


@router.patch("/seasons/{season_id}", response_model=SeasonOut)
def update_season(
    season_id: uuid.UUID,
    payload: SeasonUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    season = (
        db.query(Season)
        .filter(Season.id == season_id, Season.user_id == current_user.id)
        .first()
    )
    if not season:
        raise HTTPException(status_code=404, detail="Season not found")

    if payload.is_active is True:
        db.query(Season).filter(Season.user_id == current_user.id, Season.id != season.id).update(
            {"is_active": False}
        )
        season.is_active = True
    elif payload.is_active is False:
        season.is_active = False

    if payload.title is not None:
        season.title = payload.title.strip()
    if payload.start_date is not None:
        season.start_date = payload.start_date
    if payload.end_date is not None:
        season.end_date = payload.end_date

    if season.end_date < season.start_date:
        raise HTTPException(status_code=400, detail="end_date must be after start_date")

    db.commit()
    db.refresh(season)
    bump_user_namespace(current_user.id, "goals")
    invalidate_share(season.share_token)
    return _serialize_season(season, current_user.timezone)


@router.post("/seasons/{season_id}/share", response_model=SeasonOut)
def configure_season_share(
    season_id: uuid.UUID,
    enable: bool = True,
    regenerate: bool = False,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    season = (
        db.query(Season)
        .filter(Season.id == season_id, Season.user_id == current_user.id)
        .first()
    )
    if not season:
        raise HTTPException(status_code=404, detail="Season not found")

    old_token = season.share_token
    if enable and (not season.share_token or regenerate):
        season.share_token = generate_share_token()
    elif not enable and regenerate:
        season.share_token = None

    season.share_enabled = enable
    db.commit()
    db.refresh(season)
    bump_user_namespace(current_user.id, "goals")
    invalidate_share(old_token)
    invalidate_share(season.share_token)
    return _serialize_season(season, current_user.timezone)


@router.get("/seasons/{season_id}/goals", response_model=List[GoalOut])
def list_season_goals(
    season_id: uuid.UUID,
    response: Response,
    include_archived: bool = False,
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

        query = (
            db.query(Goal)
            .options(selectinload(Goal.roadblock_plans))
            .filter(Goal.season_id == season.id)
        )
        if not include_archived:
            query = query.filter(Goal.is_archived.is_(False))
        return query.order_by(Goal.sort_order.asc(), Goal.created_at.asc()).all()

    return cached_user_fetch(
        current_user.id,
        ("goals",),
        f"season_goals:{season_id}:{include_archived}",
        ttl,
        _load,
        schema=List[GoalOut],
        response=response,
    )


@router.post("/goals", response_model=GoalOut, status_code=status.HTTP_201_CREATED)
def create_goal(
    payload: GoalCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    season = (
        db.query(Season)
        .filter(Season.id == payload.season_id, Season.user_id == current_user.id)
        .first()
    )
    if not season:
        raise HTTPException(status_code=404, detail="Season not found")

    active_count = (
        db.query(Goal)
        .filter(Goal.season_id == season.id, Goal.is_archived.is_(False))
        .count()
    )
    if active_count >= 5 and not payload.acknowledge_soft_limit:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={
                "code": "GOAL_SOFT_LIMIT",
                "message": (
                    "SPARK recommends pinning 3 to 5 goals per 12-week Season to preserve focus. "
                    "Confirm acknowledge_soft_limit=true if you intentionally want a 6th goal."
                ),
                "active_goal_count": active_count,
            },
        )

    goal = Goal(
        season_id=season.id,
        title=payload.title.strip(),
        approach_statement=payload.approach_statement.strip(),
        wish_statement=payload.wish_statement.strip() if payload.wish_statement else None,
        outcome_vision=payload.outcome_vision.strip() if payload.outcome_vision else None,
        target_weekly_blocks=payload.target_weekly_blocks,
        default_block_duration_mins=payload.default_block_duration_mins,
        finish_line_date=payload.finish_line_date or season.end_date,
        color_hex=payload.color_hex,
        icon_slug=payload.icon_slug,
        sort_order=active_count,
    )
    db.add(goal)
    db.flush()

    for rb in payload.roadblock_plans:
        db.add(
            RoadblockPlan(
                goal_id=goal.id,
                obstacle_trigger=rb.obstacle_trigger.strip(),
                fallback_action=rb.fallback_action.strip(),
                fallback_duration_mins=rb.fallback_duration_mins,
                trigger_category=rb.trigger_category,
            )
        )

    db.commit()
    bump_user_namespace(current_user.id, "goals")
    invalidate_share(season.share_token)
    return (
        db.query(Goal)
        .options(selectinload(Goal.roadblock_plans))
        .filter(Goal.id == goal.id)
        .first()
    )


@router.patch("/goals/{goal_id}", response_model=GoalOut)
def update_goal(
    goal_id: uuid.UUID,
    payload: GoalUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = (
        db.query(Goal)
        .join(Season, Goal.season_id == Season.id)
        .options(selectinload(Goal.roadblock_plans))
        .filter(Goal.id == goal_id, Season.user_id == current_user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")

    for field, value in payload.model_dump(exclude_unset=True).items():
        if isinstance(value, str):
            value = value.strip()
        setattr(goal, field, value)

    db.commit()
    db.refresh(goal)
    bump_user_namespace(current_user.id, "goals")
    return goal


@router.delete("/goals/{goal_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_goal(
    goal_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = (
        db.query(Goal)
        .join(Season, Goal.season_id == Season.id)
        .filter(Goal.id == goal_id, Season.user_id == current_user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")
    db.delete(goal)
    db.commit()
    bump_user_namespace(current_user.id, "goals", "planning")


@router.post("/goals/{goal_id}/roadblocks", response_model=RoadblockPlanOut, status_code=status.HTTP_201_CREATED)
def add_roadblock_plan(
    goal_id: uuid.UUID,
    payload: RoadblockPlanIn,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    goal = (
        db.query(Goal)
        .join(Season, Goal.season_id == Season.id)
        .filter(Goal.id == goal_id, Season.user_id == current_user.id)
        .first()
    )
    if not goal:
        raise HTTPException(status_code=404, detail="Goal not found")

    rb = RoadblockPlan(
        goal_id=goal.id,
        obstacle_trigger=payload.obstacle_trigger.strip(),
        fallback_action=payload.fallback_action.strip(),
        fallback_duration_mins=payload.fallback_duration_mins,
        trigger_category=payload.trigger_category,
    )
    db.add(rb)
    db.commit()
    db.refresh(rb)
    bump_user_namespace(current_user.id, "goals")
    return rb


@router.delete("/goals/{goal_id}/roadblocks/{roadblock_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_roadblock_plan(
    goal_id: uuid.UUID,
    roadblock_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    rb = (
        db.query(RoadblockPlan)
        .join(Goal, RoadblockPlan.goal_id == Goal.id)
        .join(Season, Goal.season_id == Season.id)
        .filter(
            RoadblockPlan.id == roadblock_id,
            Goal.id == goal_id,
            Season.user_id == current_user.id,
        )
        .first()
    )
    if not rb:
        raise HTTPException(status_code=404, detail="RoadblockPlan not found")

    remaining = db.query(RoadblockPlan).filter(RoadblockPlan.goal_id == goal_id).count()
    if remaining <= 1:
        raise HTTPException(
            status_code=400,
            detail="Every goal must retain at least one WOOP If-Then RoadblockPlan.",
        )
    db.delete(rb)
    db.commit()
    bump_user_namespace(current_user.id, "goals")


@router.post("/goals/approach-framing", response_model=ApproachFramingResponse)
async def check_approach_framing(
    payload: ApproachFramingRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    res = evaluate_approach_framing_deterministic(payload.text)
    if res.is_avoidance and payload.use_llm:
        settings_row = (
            db.query(UserIntegrationSettings)
            .filter(UserIntegrationSettings.user_id == current_user.id)
            .first()
        )
        llm_suggestions = await suggest_approach_framing_with_llm(payload.text, settings_row)
        if llm_suggestions:
            res.suggestions = llm_suggestions
            res.source = "llm"
    return res


@router.get("/support-areas", response_model=List[SupportAreaOut])
def list_support_areas(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        areas = (
            db.query(SupportArea)
            .filter(SupportArea.user_id == current_user.id)
            .order_by(SupportArea.is_default.desc(), SupportArea.created_at.asc())
            .all()
        )
        if not areas:
            areas = ensure_default_support_areas(db, current_user)
            db.commit()
        else:
            before = [a.description for a in areas]
            areas = ensure_default_support_areas(db, current_user)
            if [a.description for a in areas] != before:
                db.commit()
        return areas

    return cached_user_fetch(
        current_user.id,
        ("goals",),
        "support_areas",
        ttl,
        _load,
        schema=List[SupportAreaOut],
        response=response,
    )


@router.post("/support-areas", response_model=SupportAreaOut, status_code=status.HTTP_201_CREATED)
def create_support_area(
    payload: SupportAreaCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    area = SupportArea(
        user_id=current_user.id,
        name=payload.name.strip(),
        description=payload.description.strip(),
        color_hex=payload.color_hex,
        icon_slug=payload.icon_slug,
        is_default=False,
    )
    db.add(area)
    db.commit()
    db.refresh(area)
    bump_user_namespace(current_user.id, "goals")
    return area


@router.patch("/support-areas/{area_id}", response_model=SupportAreaOut)
def update_support_area(
    area_id: uuid.UUID,
    payload: SupportAreaUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    area = (
        db.query(SupportArea)
        .filter(SupportArea.id == area_id, SupportArea.user_id == current_user.id)
        .first()
    )
    if not area:
        raise HTTPException(status_code=404, detail="Support Area not found")
    for k, v in payload.model_dump(exclude_unset=True).items():
        setattr(area, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    db.refresh(area)
    bump_user_namespace(current_user.id, "goals")
    return area


@router.delete("/support-areas/{area_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_support_area(
    area_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    area = (
        db.query(SupportArea)
        .filter(SupportArea.id == area_id, SupportArea.user_id == current_user.id)
        .first()
    )
    if not area:
        raise HTTPException(status_code=404, detail="Support Area not found")
    db.delete(area)
    db.commit()
    bump_user_namespace(current_user.id, "goals", "planning")
