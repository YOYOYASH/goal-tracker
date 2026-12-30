from __future__ import annotations

import uuid
from datetime import datetime
from typing import Optional

from fastapi import HTTPException, status
from sqlalchemy.orm import Session

from app.models.enums import BlockState
from app.models.integrations import ExternalCalendarEvent
from app.models.planning import TimeBlock


def find_slot_conflict(
    db: Session,
    user_id: uuid.UUID,
    start_time: datetime,
    end_time: datetime,
    exclude_block_id: Optional[uuid.UUID] = None,
) -> Optional[str]:
    """Return a human-readable conflict description if [start_time, end_time) overlaps
    a synced external event (non-all-day) or an active SPARK TimeBlock.
    """
    ext = (
        db.query(ExternalCalendarEvent)
        .filter(
            ExternalCalendarEvent.user_id == user_id,
            ExternalCalendarEvent.is_all_day.is_(False),
            ExternalCalendarEvent.start_time < end_time,
            ExternalCalendarEvent.end_time > start_time,
        )
        .first()
    )
    if ext:
        return f'Cannot overwrite synced calendar event "{ext.title}". Only empty slots can be blocked.'

    block_query = db.query(TimeBlock).filter(
        TimeBlock.user_id == user_id,
        TimeBlock.state != BlockState.SKIPPED,
        TimeBlock.start_time < end_time,
        TimeBlock.end_time > start_time,
    )
    if exclude_block_id is not None:
        block_query = block_query.filter(TimeBlock.id != exclude_block_id)

    existing = block_query.first()
    if existing:
        return f'Time slot overlaps existing block "{existing.title}". Only empty slots can be blocked.'

    return None


def ensure_slot_is_empty(
    db: Session,
    user_id: uuid.UUID,
    start_time: datetime,
    end_time: datetime,
    exclude_block_id: Optional[uuid.UUID] = None,
) -> None:
    """Raise 409 Conflict if the target time window is not empty."""
    conflict = find_slot_conflict(
        db=db,
        user_id=user_id,
        start_time=start_time,
        end_time=end_time,
        exclude_block_id=exclude_block_id,
    )
    if conflict:
        raise HTTPException(
            status_code=status.HTTP_409_CONFLICT,
            detail={"code": "SLOT_CONFLICT", "message": conflict},
        )
