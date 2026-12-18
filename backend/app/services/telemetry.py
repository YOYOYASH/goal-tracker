from __future__ import annotations

import math
from collections import defaultdict
from datetime import date, datetime, time, timedelta, timezone
from typing import Dict, List, Optional, Tuple
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from sqlalchemy.orm import Session, selectinload

from app.models.enums import BlockState, EnergyLevel, GoalStatus, SkipReason
from app.models.goal import Goal
from app.models.planning import TimeBlock
from app.models.season import Season
from app.models.user import User
from app.schemas.analytics import (
    EnergyDistributionItem,
    GoalTelemetryOut,
    SkipBreakdownItem,
    TelemetrySummaryOut,
)


def safe_zoneinfo(tz_name: str | None) -> ZoneInfo:
    if not tz_name:
        return ZoneInfo("UTC")
    try:
        return ZoneInfo(tz_name)
    except ZoneInfoNotFoundError:
        return ZoneInfo("UTC")


def get_week_bounds(
    season: Season,
    week_number: Optional[int],
    user_tz: str,
    now_utc: Optional[datetime] = None,
) -> Tuple[int, date, date, datetime, datetime]:
    """Resolve week number (1..12) and UTC timestamp boundaries for a Season week."""
    tz = safe_zoneinfo(user_tz)
    now = now_utc or datetime.now(timezone.utc)
    local_today = now.astimezone(tz).date()

    total_days = max(1, (season.end_date - season.start_date).days + 1)
    total_weeks = max(1, math.ceil(total_days / 7))

    if week_number is None:
        days_since_start = (local_today - season.start_date).days
        if days_since_start < 0:
            resolved_week = 1
        else:
            resolved_week = min(total_weeks, (days_since_start // 7) + 1)
    else:
        resolved_week = max(1, min(total_weeks, week_number))

    week_start_date = season.start_date + timedelta(days=(resolved_week - 1) * 7)
    week_end_date = min(season.end_date, week_start_date + timedelta(days=6))

    start_local = datetime.combine(week_start_date, time.min, tzinfo=tz)
    end_local = datetime.combine(week_end_date + timedelta(days=1), time.min, tzinfo=tz)
    return (
        resolved_week,
        week_start_date,
        week_end_date,
        start_local.astimezone(timezone.utc),
        end_local.astimezone(timezone.utc),
    )


def get_season_total_weeks(season: Season) -> int:
    total_days = max(1, (season.end_date - season.start_date).days + 1)
    return max(1, math.ceil(total_days / 7))


def _hours_between(start: datetime, end: datetime) -> float:
    return max(0.0, (end - start).total_seconds() / 3600.0)


def compute_weekly_telemetry(
    db: Session,
    user: User,
    season: Season,
    week_number: Optional[int] = None,
    now_utc: Optional[datetime] = None,
) -> TelemetrySummaryOut:
    """Compute Consistency Score, per-goal hours, skip breakdown, and energy metrics.

    Support Area blocks are strictly excluded from Goal Consistency Score per FR-04.
    Mid-week live Consistency Score counts Completed + Fallback Completed blocks over
    actioned or elapsed Goal blocks (which equals all weekly Goal blocks at Sunday Review).
    """
    now = now_utc or datetime.now(timezone.utc)
    resolved_week, week_start_date, week_end_date, start_utc, end_utc = get_week_bounds(
        season, week_number, user.timezone, now
    )

    goals = (
        db.query(Goal)
        .options(selectinload(Goal.roadblock_plans))
        .filter(Goal.season_id == season.id, Goal.is_archived.is_(False))
        .order_by(Goal.sort_order.asc(), Goal.created_at.asc())
        .all()
    )
    goal_ids = {g.id for g in goals}

    blocks = (
        db.query(TimeBlock)
        .filter(
            TimeBlock.user_id == user.id,
            TimeBlock.start_time >= start_utc,
            TimeBlock.start_time < end_utc,
        )
        .all()
    )

    goal_blocks = [b for b in blocks if b.goal_id in goal_ids]
    support_blocks = [b for b in blocks if b.support_area_id is not None and b.goal_id is None]

    support_area_hours = round(
        sum(_hours_between(b.start_time, b.end_time) for b in support_blocks), 2
    )

    completed_regular = 0
    fallback_completed = 0
    skipped_count = 0
    fallback_triggered_count = 0
    actioned_or_elapsed = 0

    skip_counts: Dict[SkipReason, int] = defaultdict(int)
    energy_planned: Dict[EnergyLevel, float] = defaultdict(float)
    energy_completed: Dict[EnergyLevel, float] = defaultdict(float)

    per_goal: Dict[str, dict] = {
        str(g.id): {
            "planned_hours": 0.0,
            "completed_hours": 0.0,
            "fallback_completed_hours": 0.0,
            "planned_blocks": 0,
            "completed_blocks": 0,
            "fallback_completed_blocks": 0,
            "skipped_blocks": 0,
        }
        for g in goals
    }

    for b in goal_blocks:
        hrs = _hours_between(b.start_time, b.end_time)
        gid = str(b.goal_id)
        stats = per_goal[gid]
        stats["planned_blocks"] += 1
        stats["planned_hours"] += hrs

        energy_planned[b.energy_level] += hrs

        if b.is_fallback:
            fallback_triggered_count += 1

        is_elapsed_or_actioned = (
            b.state in (BlockState.COMPLETED, BlockState.SKIPPED) or b.end_time <= now
        )
        if is_elapsed_or_actioned:
            actioned_or_elapsed += 1

        if b.state == BlockState.COMPLETED:
            energy_completed[b.energy_level] += hrs
            if b.is_fallback:
                fallback_completed += 1
                stats["fallback_completed_blocks"] += 1
                stats["fallback_completed_hours"] += hrs
            else:
                completed_regular += 1
                stats["completed_blocks"] += 1
                stats["completed_hours"] += hrs
        elif b.state == BlockState.SKIPPED:
            skipped_count += 1
            stats["skipped_blocks"] += 1
            reason = b.skip_reason or SkipReason.OTHER
            skip_counts[reason] += 1

    total_completed = completed_regular + fallback_completed
    if actioned_or_elapsed > 0:
        consistency_score = round((total_completed / actioned_or_elapsed) * 100.0, 1)
    else:
        consistency_score = 0.0

    # Fallback activation rate: converted fallback sessions vs total skip/fallback friction events
    friction_total = skipped_count + fallback_triggered_count
    fallback_activation_rate = (
        round((fallback_triggered_count / friction_total) * 100.0, 1)
        if friction_total > 0
        else 0.0
    )

    goal_telemetry: List[GoalTelemetryOut] = []
    for g in goals:
        s = per_goal[str(g.id)]
        target_hours = round((g.target_weekly_blocks * g.default_block_duration_mins) / 60.0, 2)
        achieved_blocks = s["completed_blocks"] + s["fallback_completed_blocks"]
        ratio = achieved_blocks / max(1, g.target_weekly_blocks)
        if ratio >= 0.75:
            health = GoalStatus.ON_TRACK
        elif ratio >= 0.4:
            health = GoalStatus.AT_RISK
        else:
            health = GoalStatus.OFF_TRACK

        goal_telemetry.append(
            GoalTelemetryOut(
                goal_id=g.id,
                goal_title=g.title,
                color_hex=g.color_hex,
                icon_slug=g.icon_slug,
                status=g.status,
                target_weekly_blocks=g.target_weekly_blocks,
                target_weekly_hours=target_hours,
                planned_hours=round(s["planned_hours"], 2),
                completed_hours=round(s["completed_hours"], 2),
                fallback_completed_hours=round(s["fallback_completed_hours"], 2),
                planned_blocks=s["planned_blocks"],
                completed_blocks=s["completed_blocks"],
                fallback_completed_blocks=s["fallback_completed_blocks"],
                skipped_blocks=s["skipped_blocks"],
                health_badge=health,
            )
        )

    skip_breakdown: List[SkipBreakdownItem] = []
    for reason, cnt in sorted(skip_counts.items(), key=lambda x: x[1], reverse=True):
        pct = round((cnt / skipped_count) * 100.0, 1) if skipped_count > 0 else 0.0
        skip_breakdown.append(SkipBreakdownItem(reason=reason, count=cnt, percentage=pct))

    energy_distribution = [
        EnergyDistributionItem(
            energy_level=level.value,
            planned_hours=round(energy_planned[level], 2),
            completed_hours=round(energy_completed[level], 2),
        )
        for level in (EnergyLevel.HIGH, EnergyLevel.MEDIUM, EnergyLevel.LOW)
    ]

    return TelemetrySummaryOut(
        season_id=season.id,
        week_number=resolved_week,
        week_start_date=week_start_date,
        week_end_date=week_end_date,
        consistency_score=consistency_score,
        target_consistency=80.0,
        planned_blocks=len(goal_blocks),
        actioned_or_elapsed_blocks=actioned_or_elapsed,
        completed_blocks=completed_regular,
        fallback_completed_blocks=fallback_completed,
        skipped_blocks=skipped_count,
        fallback_activation_rate=fallback_activation_rate,
        support_area_hours=support_area_hours,
        goals=goal_telemetry,
        skip_breakdown=skip_breakdown,
        energy_distribution=energy_distribution,
    )
