from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import List, Literal, Optional

from pydantic import BaseModel, Field, model_validator

from app.models.enums import BlockState, EnergyLevel, SkipReason
from app.schemas.season import RoadblockPlanOut


class TaskCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    goal_id: Optional[uuid.UUID] = None
    support_area_id: Optional[uuid.UUID] = None
    estimated_minutes: int = Field(default=60, ge=15, le=480)
    energy_level: EnergyLevel = EnergyLevel.MEDIUM

    @model_validator(mode="after")
    def check_exclusive_parent(self):
        if self.goal_id and self.support_area_id:
            raise ValueError("Task cannot belong to both a Goal and a Support Area")
        return self


class TaskUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    goal_id: Optional[uuid.UUID] = None
    support_area_id: Optional[uuid.UUID] = None
    estimated_minutes: Optional[int] = Field(default=None, ge=15, le=480)
    energy_level: Optional[EnergyLevel] = None
    is_completed: Optional[bool] = None


class TaskOut(BaseModel):
    id: uuid.UUID
    goal_id: Optional[uuid.UUID]
    support_area_id: Optional[uuid.UUID]
    title: str
    estimated_minutes: int
    energy_level: EnergyLevel
    is_completed: bool
    created_at: datetime

    model_config = {"from_attributes": True}


class BlockSeriesCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    goal_id: Optional[uuid.UUID] = None
    support_area_id: Optional[uuid.UUID] = None
    days_of_week: List[int] = Field(min_length=1, max_length=7)
    local_start_time: str = Field(pattern=r"^([01]\d|2[0-3]):(00|15|30|45)$")
    duration_mins: int = Field(default=60, ge=15, le=480)
    energy_level: EnergyLevel = EnergyLevel.HIGH
    where_statement: str = Field(default="", max_length=255)
    what_statement: str = Field(default="", max_length=255)
    materialize_for_week_start: Optional[date] = None

    @model_validator(mode="after")
    def check_fields(self):
        if self.goal_id and self.support_area_id:
            raise ValueError("Series cannot belong to both a Goal and a Support Area")
        if self.duration_mins % 15 != 0:
            raise ValueError("duration_mins must be a multiple of 15")
        if any(d < 0 or d > 6 for d in self.days_of_week):
            raise ValueError("days_of_week must contain integers from 0 (Mon) to 6 (Sun)")
        return self


class BlockSeriesOut(BaseModel):
    id: uuid.UUID
    goal_id: Optional[uuid.UUID]
    support_area_id: Optional[uuid.UUID]
    title: str
    days_of_week: List[int]
    local_start_time: str
    duration_mins: int
    energy_level: EnergyLevel
    where_statement: str
    what_statement: str
    is_active: bool
    created_at: datetime


class TimeBlockCreate(BaseModel):
    title: str = Field(min_length=1, max_length=255)
    task_id: Optional[uuid.UUID] = None
    goal_id: Optional[uuid.UUID] = None
    support_area_id: Optional[uuid.UUID] = None
    start_time: datetime
    end_time: datetime
    energy_level: EnergyLevel = EnergyLevel.MEDIUM
    where_statement: str = Field(default="", max_length=255)
    what_statement: str = Field(default="", max_length=255)

    @model_validator(mode="after")
    def validate_times(self):
        if self.goal_id and self.support_area_id:
            raise ValueError("TimeBlock cannot belong to both a Goal and a Support Area")
        if self.end_time <= self.start_time:
            raise ValueError("end_time must be after start_time")
        return self


class TimeBlockUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    task_id: Optional[uuid.UUID] = None
    goal_id: Optional[uuid.UUID] = None
    support_area_id: Optional[uuid.UUID] = None
    start_time: Optional[datetime] = None
    end_time: Optional[datetime] = None
    energy_level: Optional[EnergyLevel] = None
    state: Optional[BlockState] = None
    where_statement: Optional[str] = Field(default=None, max_length=255)
    what_statement: Optional[str] = Field(default=None, max_length=255)


class TimeBlockOut(BaseModel):
    id: uuid.UUID
    task_id: Optional[uuid.UUID]
    goal_id: Optional[uuid.UUID]
    support_area_id: Optional[uuid.UUID]
    series_id: Optional[uuid.UUID]
    title: str
    start_time: datetime
    end_time: datetime
    energy_level: EnergyLevel
    state: BlockState
    is_fallback: bool
    fallback_roadblock_id: Optional[uuid.UUID]
    original_duration_mins: Optional[int]
    skip_reason: Optional[SkipReason]
    skip_notes: Optional[str]
    where_statement: str
    what_statement: str
    gcal_event_id: Optional[str]
    last_synced_at: Optional[datetime]
    created_at: datetime
    updated_at: datetime

    model_config = {"from_attributes": True}


class TimeBlockSkipRequest(BaseModel):
    action: Literal["PREVIEW", "SKIP", "USE_FALLBACK", "RESCHEDULE"] = "SKIP"
    skip_reason: SkipReason = SkipReason.LOW_ENERGY
    skip_notes: Optional[str] = Field(default=None, max_length=500)
    roadblock_plan_id: Optional[uuid.UUID] = None
    reschedule_start_time: Optional[datetime] = None


class TimeBlockSkipResponse(BaseModel):
    block: TimeBlockOut
    triggered_roadblock: Optional[RoadblockPlanOut] = None
    available_roadblocks: List[RoadblockPlanOut] = []
    consistency_score: float


class ExternalCalendarEventOut(BaseModel):
    id: uuid.UUID
    source: str
    calendar_id: str
    external_id: str
    title: str
    start_time: datetime
    end_time: datetime
    is_all_day: bool

    model_config = {"from_attributes": True}
