from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import List, Optional

from pydantic import BaseModel, Field, field_validator

from app.models.enums import GoalStatus, SkipReason


class SeasonCreate(BaseModel):
    title: str = Field(min_length=1, max_length=100)
    start_date: date
    end_date: Optional[date] = None
    is_active: bool = True


class SeasonUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=100)
    start_date: Optional[date] = None
    end_date: Optional[date] = None
    is_active: Optional[bool] = None


class SeasonOut(BaseModel):
    id: uuid.UUID
    title: str
    start_date: date
    end_date: date
    is_active: bool
    current_week_number: int = 1
    total_weeks: int = 12
    share_token: Optional[str] = None
    share_enabled: bool = False
    created_at: datetime

    model_config = {"from_attributes": True}


class RoadblockPlanIn(BaseModel):
    obstacle_trigger: str = Field(min_length=2, max_length=500)
    fallback_action: str = Field(min_length=2, max_length=500)
    fallback_duration_mins: int = Field(default=15, ge=5, le=180)
    trigger_category: Optional[SkipReason] = None


class RoadblockPlanOut(BaseModel):
    id: uuid.UUID
    goal_id: uuid.UUID
    obstacle_trigger: str
    fallback_action: str
    fallback_duration_mins: int
    trigger_category: Optional[SkipReason] = None
    created_at: datetime

    model_config = {"from_attributes": True}


class GoalCreate(BaseModel):
    season_id: uuid.UUID
    title: str = Field(min_length=1, max_length=255)
    approach_statement: str = Field(min_length=2, max_length=1000)
    wish_statement: Optional[str] = Field(default=None, max_length=1000)
    outcome_vision: Optional[str] = Field(default=None, max_length=1000)
    target_weekly_blocks: int = Field(default=4, ge=1, le=50)
    default_block_duration_mins: int = Field(default=60, ge=15, le=360)
    finish_line_date: Optional[date] = None
    color_hex: str = Field(default="#2563EB", pattern=r"^#[0-9A-Fa-f]{6}$")
    icon_slug: str = Field(default="target", max_length=50)
    roadblock_plans: List[RoadblockPlanIn] = Field(min_length=1)
    acknowledge_soft_limit: bool = False

    @field_validator("default_block_duration_mins")
    @classmethod
    def check_15m_increment(cls, v: int) -> int:
        if v % 15 != 0:
            raise ValueError("default_block_duration_mins must be a multiple of 15")
        return v


class GoalUpdate(BaseModel):
    title: Optional[str] = Field(default=None, min_length=1, max_length=255)
    approach_statement: Optional[str] = Field(default=None, min_length=2, max_length=1000)
    wish_statement: Optional[str] = Field(default=None, max_length=1000)
    outcome_vision: Optional[str] = Field(default=None, max_length=1000)
    target_weekly_blocks: Optional[int] = Field(default=None, ge=1, le=50)
    default_block_duration_mins: Optional[int] = Field(default=None, ge=15, le=360)
    finish_line_date: Optional[date] = None
    color_hex: Optional[str] = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    icon_slug: Optional[str] = Field(default=None, max_length=50)
    status: Optional[GoalStatus] = None
    is_archived: Optional[bool] = None
    sort_order: Optional[int] = None


class GoalOut(BaseModel):
    id: uuid.UUID
    season_id: uuid.UUID
    title: str
    approach_statement: str
    wish_statement: Optional[str]
    outcome_vision: Optional[str]
    target_weekly_blocks: int
    default_block_duration_mins: int
    finish_line_date: date
    color_hex: str
    icon_slug: str
    status: GoalStatus
    is_archived: bool
    sort_order: int
    roadblock_plans: List[RoadblockPlanOut] = []
    created_at: datetime

    model_config = {"from_attributes": True}


class ApproachFramingRequest(BaseModel):
    text: str = Field(min_length=1, max_length=500)
    use_llm: bool = True


class ApproachFramingResponse(BaseModel):
    is_avoidance: bool
    matched_terms: List[str]
    suggestions: List[str]
    rationale: str
    source: str


class SupportAreaCreate(BaseModel):
    name: str = Field(min_length=1, max_length=80)
    description: str = Field(default="", max_length=255)
    color_hex: str = Field(default="#64748B", pattern=r"^#[0-9A-Fa-f]{6}$")
    icon_slug: str = Field(default="folder", max_length=50)


class SupportAreaUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    description: Optional[str] = Field(default=None, max_length=255)
    color_hex: Optional[str] = Field(default=None, pattern=r"^#[0-9A-Fa-f]{6}$")
    icon_slug: Optional[str] = Field(default=None, max_length=50)


class SupportAreaOut(BaseModel):
    id: uuid.UUID
    name: str
    description: str = ""
    color_hex: str
    icon_slug: str
    is_default: bool
    created_at: datetime

    model_config = {"from_attributes": True}
