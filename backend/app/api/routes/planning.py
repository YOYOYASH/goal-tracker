from __future__ import annotations

import json
import uuid
from datetime import date, datetime, timedelta, timezone
from typing import List, Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Query, Response, status
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, resolve_user_season
from app.core.config import get_settings
from app.db.session import get_db
from app.models.enums import BlockState, EnergyLevel
from app.models.goal import Goal, RoadblockPlan, SupportArea
from app.models.integrations import ExternalCalendarEvent, UserIntegrationSettings
from app.models.planning import BlockSeries, Task, TimeBlock
from app.models.season import Season
from app.models.user import User
from app.schemas.planning import (
    BlockSeriesCreate,
    BlockSeriesOut,
    ExternalCalendarEventOut,
    TaskCreate,
    TaskOut,
    TaskUpdate,
    TimeBlockCreate,
    TimeBlockOut,
    TimeBlockSkipRequest,
    TimeBlockSkipResponse,
    TimeBlockUpdate,
)
from app.schemas.season import RoadblockPlanOut
from app.services.cache import bump_user_namespace, cached_user_fetch
from app.services.conflicts import ensure_slot_is_empty
from app.services.gcal import delete_block_from_gcal, push_block_to_gcal
from app.services.recurrence import materialize_series_for_week
from app.services.telemetry import compute_weekly_telemetry
from app.services.webhooks import dispatch_webhook_event_sync

router = APIRouter(tags=["tasks-and-calendar"])


def _verify_parent_ownership(
    db: Session,
    user: User,
    goal_id: Optional[uuid.UUID],
    support_area_id: Optional[uuid.UUID],
) -> None:
    if goal_id:
        goal = (
            db.query(Goal)
            .join(Season, Goal.season_id == Season.id)
            .filter(Goal.id == goal_id, Season.user_id == user.id)
            .first()
        )
        if not goal:
            raise HTTPException(status_code=404, detail="Goal not found")
    if support_area_id:
        area = (
            db.query(SupportArea)
            .filter(SupportArea.id == support_area_id, SupportArea.user_id == user.id)
            .first()
        )
        if not area:
            raise HTTPException(status_code=404, detail="Support Area not found")


def _snap_to_15m(dt: datetime) -> datetime:
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=timezone.utc)
    dt_utc = dt.astimezone(timezone.utc)
    minute = (dt_utc.minute // 15) * 15
    return dt_utc.replace(minute=minute, second=0, microsecond=0)


async def _sync_block_gcal_bg(user_id: uuid.UUID, block_id: uuid.UUID) -> None:
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        settings_row = (
            db.query(UserIntegrationSettings)
            .filter(UserIntegrationSettings.user_id == user_id)
            .first()
        )
        block = (
            db.query(TimeBlock)
            .filter(TimeBlock.id == block_id, TimeBlock.user_id == user_id)
            .first()
        )
        if block and settings_row and settings_row.gcal_connected:
            await push_block_to_gcal(db, settings_row, block)
    finally:
        db.close()


async def _delete_block_gcal_bg(
    user_id: uuid.UUID, gcal_event_id: Optional[str], gcal_calendar_id: Optional[str]
) -> None:
    from app.db.session import SessionLocal

    db = SessionLocal()
    try:
        settings_row = (
            db.query(UserIntegrationSettings)
            .filter(UserIntegrationSettings.user_id == user_id)
            .first()
        )
        if settings_row and settings_row.gcal_connected and gcal_event_id:
            await delete_block_from_gcal(db, settings_row, gcal_event_id, gcal_calendar_id)
    finally:
        db.close()


# ---- TASKS ----


@router.get("/tasks", response_model=List[TaskOut])
def list_tasks(
    response: Response,
    goal_id: Optional[uuid.UUID] = None,
    support_area_id: Optional[uuid.UUID] = None,
    include_completed: bool = True,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        query = db.query(Task).filter(Task.user_id == current_user.id)
        if goal_id:
            query = query.filter(Task.goal_id == goal_id)
        if support_area_id:
            query = query.filter(Task.support_area_id == support_area_id)
        if not include_completed:
            query = query.filter(Task.is_completed.is_(False))
        return query.order_by(Task.is_completed.asc(), Task.created_at.desc()).all()

    return cached_user_fetch(
        current_user.id,
        ("planning",),
        f"tasks:{goal_id}:{support_area_id}:{include_completed}",
        ttl,
        _load,
        schema=List[TaskOut],
        response=response,
    )


@router.post("/tasks", response_model=TaskOut, status_code=status.HTTP_201_CREATED)
def create_task(
    payload: TaskCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _verify_parent_ownership(db, current_user, payload.goal_id, payload.support_area_id)

    support_area_id = payload.support_area_id
    if not payload.goal_id and not support_area_id:
        inbox = (
            db.query(SupportArea)
            .filter(SupportArea.user_id == current_user.id, SupportArea.name == "Inbox")
            .first()
        )
        if inbox:
            support_area_id = inbox.id

    task = Task(
        user_id=current_user.id,
        goal_id=payload.goal_id,
        support_area_id=support_area_id,
        title=payload.title.strip(),
        estimated_minutes=payload.estimated_minutes,
        energy_level=payload.energy_level,
    )
    db.add(task)
    db.commit()
    db.refresh(task)
    bump_user_namespace(current_user.id, "planning")
    return task


@router.patch("/tasks/{task_id}", response_model=TaskOut)
def update_task(
    task_id: uuid.UUID,
    payload: TaskUpdate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")

    updates = payload.model_dump(exclude_unset=True)
    new_goal = updates.get("goal_id", task.goal_id)
    new_area = updates.get("support_area_id", task.support_area_id)
    if "goal_id" in updates and updates["goal_id"] is not None:
        new_area = None
        updates["support_area_id"] = None
    elif "support_area_id" in updates and updates["support_area_id"] is not None:
        new_goal = None
        updates["goal_id"] = None

    _verify_parent_ownership(db, current_user, new_goal, new_area)
    for k, v in updates.items():
        setattr(task, k, v.strip() if isinstance(v, str) else v)

    db.commit()
    db.refresh(task)
    bump_user_namespace(current_user.id, "planning")
    return task


@router.delete("/tasks/{task_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_task(
    task_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    task = db.query(Task).filter(Task.id == task_id, Task.user_id == current_user.id).first()
    if not task:
        raise HTTPException(status_code=404, detail="Task not found")
    db.delete(task)
    db.commit()
    bump_user_namespace(current_user.id, "planning")


# ---- RECURRING BLOCK SERIES ----


def _serialize_series(s: BlockSeries) -> BlockSeriesOut:
    return BlockSeriesOut(
        id=s.id,
        goal_id=s.goal_id,
        support_area_id=s.support_area_id,
        title=s.title,
        days_of_week=json.loads(s.days_of_week),
        local_start_time=s.local_start_time,
        duration_mins=s.duration_mins,
        energy_level=s.energy_level,
        where_statement=s.where_statement,
        what_statement=s.what_statement,
        is_active=s.is_active,
        created_at=s.created_at,
    )


@router.get("/block-series", response_model=List[BlockSeriesOut])
def list_block_series(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds

    def _load():
        rows = (
            db.query(BlockSeries)
            .filter(BlockSeries.user_id == current_user.id)
            .order_by(BlockSeries.created_at.desc())
            .all()
        )
        return [_serialize_series(r) for r in rows]

    return cached_user_fetch(
        current_user.id,
        ("planning",),
        "block_series",
        ttl,
        _load,
        schema=List[BlockSeriesOut],
        response=response,
    )


@router.post("/block-series", response_model=BlockSeriesOut, status_code=status.HTTP_201_CREATED)
def create_block_series(
    payload: BlockSeriesCreate,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _verify_parent_ownership(db, current_user, payload.goal_id, payload.support_area_id)
    series = BlockSeries(
        user_id=current_user.id,
        goal_id=payload.goal_id,
        support_area_id=payload.support_area_id,
        title=payload.title.strip(),
        days_of_week=json.dumps(sorted(set(payload.days_of_week))),
        local_start_time=payload.local_start_time,
        duration_mins=payload.duration_mins,
        energy_level=payload.energy_level,
        where_statement=payload.where_statement.strip(),
        what_statement=payload.what_statement.strip(),
    )
    db.add(series)
    db.flush()

    if payload.materialize_for_week_start:
        materialize_series_for_week(db, current_user, payload.materialize_for_week_start, [series])

    db.commit()
    db.refresh(series)
    bump_user_namespace(current_user.id, "planning")
    return _serialize_series(series)


@router.delete("/block-series/{series_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_block_series(
    series_id: uuid.UUID,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    series = (
        db.query(BlockSeries)
        .filter(BlockSeries.id == series_id, BlockSeries.user_id == current_user.id)
        .first()
    )
    if not series:
        raise HTTPException(status_code=404, detail="BlockSeries not found")
    db.delete(series)
    db.commit()
    bump_user_namespace(current_user.id, "planning")


@router.post("/block-series/materialize", response_model=List[TimeBlockOut])
def materialize_week_series(
    week_start_date: date,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    created = materialize_series_for_week(db, current_user, week_start_date)
    db.commit()
    for b in created:
        db.refresh(b)
    bump_user_namespace(current_user.id, "planning")
    return created


# ---- TIME BLOCKS & EXTERNAL EVENTS ----


@router.get("/time-blocks", response_model=List[TimeBlockOut])
def list_time_blocks(
    response: Response,
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    goal_id: Optional[uuid.UUID] = Query(default=None),
    energy_level: Optional[EnergyLevel] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds
    subkey = (
        f"time_blocks:{start.isoformat() if start else ''}:{end.isoformat() if end else ''}:"
        f"{goal_id or ''}:{energy_level.value if energy_level else ''}"
    )

    def _load():
        query = db.query(TimeBlock).filter(TimeBlock.user_id == current_user.id)
        if start:
            query = query.filter(TimeBlock.end_time > start)
        if end:
            query = query.filter(TimeBlock.start_time < end)
        if goal_id:
            query = query.filter(TimeBlock.goal_id == goal_id)
        if energy_level:
            query = query.filter(TimeBlock.energy_level == energy_level)
        return query.order_by(TimeBlock.start_time.asc()).all()

    return cached_user_fetch(
        current_user.id,
        ("planning",),
        subkey,
        ttl,
        _load,
        schema=List[TimeBlockOut],
        response=response,
    )


@router.post("/time-blocks", response_model=TimeBlockOut, status_code=status.HTTP_201_CREATED)
def create_time_block(
    payload: TimeBlockCreate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    _verify_parent_ownership(db, current_user, payload.goal_id, payload.support_area_id)

    goal_id = payload.goal_id
    support_area_id = payload.support_area_id
    if payload.task_id:
        task = (
            db.query(Task)
            .filter(Task.id == payload.task_id, Task.user_id == current_user.id)
            .first()
        )
        if not task:
            raise HTTPException(status_code=404, detail="Task not found")
        if not goal_id and not support_area_id:
            goal_id = task.goal_id
            support_area_id = task.support_area_id

    start_snapped = _snap_to_15m(payload.start_time)
    end_snapped = _snap_to_15m(payload.end_time)
    if end_snapped <= start_snapped:
        end_snapped = start_snapped + timedelta(minutes=15)

    ensure_slot_is_empty(db, current_user.id, start_snapped, end_snapped)

    block = TimeBlock(
        user_id=current_user.id,
        task_id=payload.task_id,
        goal_id=goal_id,
        support_area_id=support_area_id,
        title=payload.title.strip(),
        start_time=start_snapped,
        end_time=end_snapped,
        energy_level=payload.energy_level,
        state=BlockState.PLANNED,
        where_statement=payload.where_statement.strip(),
        what_statement=payload.what_statement.strip(),
    )
    db.add(block)
    db.commit()
    db.refresh(block)
    bump_user_namespace(current_user.id, "planning")
    background_tasks.add_task(_sync_block_gcal_bg, current_user.id, block.id)
    return block


@router.patch("/time-blocks/{block_id}", response_model=TimeBlockOut)
def update_time_block(
    block_id: uuid.UUID,
    payload: TimeBlockUpdate,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    block = (
        db.query(TimeBlock)
        .filter(TimeBlock.id == block_id, TimeBlock.user_id == current_user.id)
        .first()
    )
    if not block:
        raise HTTPException(status_code=404, detail="TimeBlock not found")

    prev_state = block.state
    updates = payload.model_dump(exclude_unset=True)

    if "goal_id" in updates and updates["goal_id"] is not None:
        updates["support_area_id"] = None
    elif "support_area_id" in updates and updates["support_area_id"] is not None:
        updates["goal_id"] = None

    _verify_parent_ownership(
        db,
        current_user,
        updates.get("goal_id"),
        updates.get("support_area_id"),
    )

    if "start_time" in updates and updates["start_time"] is not None:
        updates["start_time"] = _snap_to_15m(updates["start_time"])
    if "end_time" in updates and updates["end_time"] is not None:
        updates["end_time"] = _snap_to_15m(updates["end_time"])

    for k, v in updates.items():
        setattr(block, k, v.strip() if isinstance(v, str) else v)

    if block.end_time <= block.start_time:
        block.end_time = block.start_time + timedelta(minutes=15)

    if block.state != BlockState.SKIPPED and (
        "start_time" in updates or "end_time" in updates or prev_state == BlockState.SKIPPED
    ):
        ensure_slot_is_empty(
            db, current_user.id, block.start_time, block.end_time, exclude_block_id=block.id
        )

    # Sync linked task completion if marking block completed
    if block.state == BlockState.COMPLETED and block.task_id:
        task = db.query(Task).filter(Task.id == block.task_id).first()
        if task:
            task.is_completed = True

    db.commit()
    db.refresh(block)
    bump_user_namespace(current_user.id, "planning")

    background_tasks.add_task(_sync_block_gcal_bg, current_user.id, block.id)
    if prev_state != BlockState.COMPLETED and block.state == BlockState.COMPLETED:
        background_tasks.add_task(
            dispatch_webhook_event_sync,
            current_user.id,
            "block.completed",
            {
                "block_id": str(block.id),
                "goal_id": str(block.goal_id) if block.goal_id else None,
                "is_fallback": block.is_fallback,
                "title": block.title,
                "start_time": block.start_time.isoformat(),
                "end_time": block.end_time.isoformat(),
            },
        )
    return block


@router.delete("/time-blocks/{block_id}", status_code=status.HTTP_204_NO_CONTENT)
def delete_time_block(
    block_id: uuid.UUID,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    block = (
        db.query(TimeBlock)
        .filter(TimeBlock.id == block_id, TimeBlock.user_id == current_user.id)
        .first()
    )
    if not block:
        raise HTTPException(status_code=404, detail="TimeBlock not found")
    gcal_id, cal_id = block.gcal_event_id, block.gcal_calendar_id
    db.delete(block)
    db.commit()
    bump_user_namespace(current_user.id, "planning")
    if gcal_id:
        background_tasks.add_task(_delete_block_gcal_bg, current_user.id, gcal_id, cal_id)


@router.post("/time-blocks/{block_id}/skip", response_model=TimeBlockSkipResponse)
def skip_or_trigger_woop_fallback(
    block_id: uuid.UUID,
    payload: TimeBlockSkipRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    block = (
        db.query(TimeBlock)
        .filter(TimeBlock.id == block_id, TimeBlock.user_id == current_user.id)
        .first()
    )
    if not block:
        raise HTTPException(status_code=404, detail="TimeBlock not found")

    roadblocks: List[RoadblockPlan] = []
    if block.goal_id:
        roadblocks = (
            db.query(RoadblockPlan)
            .filter(RoadblockPlan.goal_id == block.goal_id)
            .order_by(RoadblockPlan.created_at.asc())
            .all()
        )

    matched_rb: Optional[RoadblockPlan] = None
    if payload.roadblock_plan_id:
        matched_rb = next((r for r in roadblocks if r.id == payload.roadblock_plan_id), None)
    if not matched_rb and roadblocks:
        matched_rb = next(
            (r for r in roadblocks if r.trigger_category == payload.skip_reason),
            roadblocks[0],
        )

    if payload.action == "PREVIEW":
        season = resolve_user_season(db, current_user)
        tel = compute_weekly_telemetry(db, current_user, season)
        return TimeBlockSkipResponse(
            block=TimeBlockOut.model_validate(block),
            triggered_roadblock=RoadblockPlanOut.model_validate(matched_rb) if matched_rb else None,
            available_roadblocks=[RoadblockPlanOut.model_validate(r) for r in roadblocks],
            consistency_score=tel.consistency_score,
        )

    if payload.action == "USE_FALLBACK":
        if not matched_rb:
            raise HTTPException(
                status_code=400,
                detail="No WOOP RoadblockPlan configured for this block's goal.",
            )
        original_mins = int((block.end_time - block.start_time).total_seconds() // 60)
        block.original_duration_mins = block.original_duration_mins or original_mins
        fallback_mins = max(15, ((matched_rb.fallback_duration_mins + 14) // 15) * 15)
        block.end_time = block.start_time + timedelta(minutes=fallback_mins)
        block.is_fallback = True
        block.fallback_roadblock_id = matched_rb.id
        block.what_statement = matched_rb.fallback_action
        block.title = f"{block.title} (WOOP Fallback)" if "(WOOP Fallback)" not in block.title else block.title
        block.state = BlockState.PLANNED
        block.skip_reason = payload.skip_reason
        block.skip_notes = payload.skip_notes
        db.commit()
        db.refresh(block)

        background_tasks.add_task(_sync_block_gcal_bg, current_user.id, block.id)
        background_tasks.add_task(
            dispatch_webhook_event_sync,
            current_user.id,
            "block.fallback_activated",
            {
                "block_id": str(block.id),
                "goal_id": str(block.goal_id) if block.goal_id else None,
                "roadblock_id": str(matched_rb.id),
                "fallback_duration_mins": fallback_mins,
                "skip_reason": payload.skip_reason.value,
            },
        )
    elif payload.action == "RESCHEDULE":
        if not payload.reschedule_start_time:
            raise HTTPException(
                status_code=400,
                detail="reschedule_start_time is required when action is RESCHEDULE.",
            )
        duration = block.end_time - block.start_time
        new_start = _snap_to_15m(payload.reschedule_start_time)
        new_end = new_start + duration
        ensure_slot_is_empty(
            db, current_user.id, new_start, new_end, exclude_block_id=block.id
        )
        block.start_time = new_start
        block.end_time = new_end
        block.state = BlockState.PLANNED
        block.skip_notes = payload.skip_notes
        db.commit()
        db.refresh(block)
        background_tasks.add_task(_sync_block_gcal_bg, current_user.id, block.id)
    else:
        # Confirm SKIP
        block.state = BlockState.SKIPPED
        block.skip_reason = payload.skip_reason
        block.skip_notes = payload.skip_notes
        db.commit()
        db.refresh(block)

        background_tasks.add_task(_sync_block_gcal_bg, current_user.id, block.id)
        background_tasks.add_task(
            dispatch_webhook_event_sync,
            current_user.id,
            "block.skipped",
            {
                "block_id": str(block.id),
                "goal_id": str(block.goal_id) if block.goal_id else None,
                "skip_reason": payload.skip_reason.value,
            },
        )

    bump_user_namespace(current_user.id, "planning")
    season = resolve_user_season(db, current_user)
    tel = compute_weekly_telemetry(db, current_user, season)
    return TimeBlockSkipResponse(
        block=TimeBlockOut.model_validate(block),
        triggered_roadblock=RoadblockPlanOut.model_validate(matched_rb) if matched_rb else None,
        available_roadblocks=[RoadblockPlanOut.model_validate(r) for r in roadblocks],
        consistency_score=tel.consistency_score,
    )


@router.get("/external-events", response_model=List[ExternalCalendarEventOut])
def list_external_events(
    response: Response,
    start: Optional[datetime] = Query(default=None),
    end: Optional[datetime] = Query(default=None),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    ttl = get_settings().cache_workspace_ttl_seconds
    subkey = f"external_events:{start.isoformat() if start else ''}:{end.isoformat() if end else ''}"

    def _load():
        query = db.query(ExternalCalendarEvent).filter(
            ExternalCalendarEvent.user_id == current_user.id
        )
        if start:
            query = query.filter(ExternalCalendarEvent.end_time > start)
        if end:
            query = query.filter(ExternalCalendarEvent.start_time < end)
        return query.order_by(ExternalCalendarEvent.start_time.asc()).all()

    return cached_user_fetch(
        current_user.id,
        ("planning",),
        subkey,
        ttl,
        _load,
        schema=List[ExternalCalendarEventOut],
        response=response,
    )
