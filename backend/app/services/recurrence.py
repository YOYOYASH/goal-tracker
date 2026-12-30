from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta, timezone
from typing import List

from sqlalchemy.orm import Session

from app.models.enums import BlockState
from app.models.planning import BlockSeries, TimeBlock
from app.models.user import User
from app.services.conflicts import find_slot_conflict
from app.services.telemetry import safe_zoneinfo


def materialize_series_for_week(
    db: Session,
    user: User,
    week_start_date: date,
    series_list: List[BlockSeries] | None = None,
) -> List[TimeBlock]:
    """Create concrete TimeBlock instances for active BlockSeries in a target week.

    Idempotent: skips any day that already has a TimeBlock linked to the same series_id.
    """
    tz = safe_zoneinfo(user.timezone)
    if series_list is None:
        series_list = (
            db.query(BlockSeries)
            .filter(BlockSeries.user_id == user.id, BlockSeries.is_active.is_(True))
            .all()
        )
    if not series_list:
        return []

    week_end_date = week_start_date + timedelta(days=7)
    start_utc = datetime.combine(week_start_date, time.min, tzinfo=tz).astimezone(timezone.utc)
    end_utc = datetime.combine(week_end_date, time.min, tzinfo=tz).astimezone(timezone.utc)

    existing_blocks = (
        db.query(TimeBlock)
        .filter(
            TimeBlock.user_id == user.id,
            TimeBlock.series_id.is_not(None),
            TimeBlock.start_time >= start_utc,
            TimeBlock.start_time < end_utc,
        )
        .all()
    )
    existing_keys = {
        (str(b.series_id), b.start_time.astimezone(tz).date()) for b in existing_blocks
    }

    created: List[TimeBlock] = []
    for series in series_list:
        try:
            days = json.loads(series.days_of_week)
        except json.JSONDecodeError:
            days = []

        hh, mm = map(int, series.local_start_time.split(":"))
        for offset in range(7):
            target_date = week_start_date + timedelta(days=offset)
            if target_date.weekday() not in days:
                continue
            if (str(series.id), target_date) in existing_keys:
                continue

            local_start = datetime.combine(target_date, time(hour=hh, minute=mm), tzinfo=tz)
            local_end = local_start + timedelta(minutes=series.duration_mins)
            start_utc_slot = local_start.astimezone(timezone.utc)
            end_utc_slot = local_end.astimezone(timezone.utc)
            if find_slot_conflict(db, user.id, start_utc_slot, end_utc_slot) is not None:
                continue

            block = TimeBlock(
                user_id=user.id,
                goal_id=series.goal_id,
                support_area_id=series.support_area_id,
                series_id=series.id,
                title=series.title,
                start_time=start_utc_slot,
                end_time=end_utc_slot,
                energy_level=series.energy_level,
                state=BlockState.PLANNED,
                where_statement=series.where_statement,
                what_statement=series.what_statement,
            )
            db.add(block)
            created.append(block)

    if created:
        db.flush()
    return created
