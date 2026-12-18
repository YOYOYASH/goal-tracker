from __future__ import annotations

import uuid
from datetime import date, datetime
from typing import Dict, List, Optional

from pydantic import BaseModel, Field

from app.models.enums import GoalStatus, SkipReason


class GoalTelemetryOut(BaseModel):
    goal_id: uuid.UUID
    goal_title: str
    color_hex: str
    icon_slug: str
    status: GoalStatus
    target_weekly_blocks: int
    target_weekly_hours: float
    planned_hours: float
    completed_hours: float
    fallback_completed_hours: float
    planned_blocks: int
    completed_blocks: int
    fallback_completed_blocks: int
    skipped_blocks: int
    health_badge: GoalStatus


class SkipBreakdownItem(BaseModel):
    reason: SkipReason
    count: int
    percentage: float


class EnergyDistributionItem(BaseModel):
    energy_level: str
    planned_hours: float
    completed_hours: float


class TelemetrySummaryOut(BaseModel):
    season_id: uuid.UUID
    week_number: int
    week_start_date: date
    week_end_date: date
    consistency_score: float
    target_consistency: float = 80.0
    planned_blocks: int
    actioned_or_elapsed_blocks: int
    completed_blocks: int
    fallback_completed_blocks: int
    skipped_blocks: int
    fallback_activation_rate: float
    support_area_hours: float
    goals: List[GoalTelemetryOut]
    skip_breakdown: List[SkipBreakdownItem]
    energy_distribution: List[EnergyDistributionItem]


class WeeklyReviewSaveRequest(BaseModel):
    goal_statuses: Dict[str, GoalStatus] = Field(default_factory=dict)
    friction_summary: str = ""
    adjustment_plan: str = ""
    submit: bool = False
    clear_orphan_blocks: bool = False
    prepopulate_next_week: bool = False


class WeeklyReviewOut(BaseModel):
    id: uuid.UUID
    season_id: uuid.UUID
    week_number: int
    week_start_date: date
    week_end_date: date
    consistency_score: float
    planned_blocks_count: int
    completed_blocks_count: int
    fallback_completed_count: int
    skipped_blocks_count: int
    goal_health_snapshot: List[dict]
    friction_summary: str
    adjustment_plan: str
    is_submitted: bool
    submitted_at: Optional[datetime]
    share_token: Optional[str]
    share_enabled: bool
    created_at: datetime


class PublicGoalShareOut(BaseModel):
    id: uuid.UUID
    title: str
    approach_statement: str
    color_hex: str
    icon_slug: str
    status: GoalStatus
    target_weekly_blocks: int
    completed_blocks: int
    progress_pct: float


class BuddyReactionCreate(BaseModel):
    emoji: str = Field(min_length=1, max_length=16)
    sender_name: str = Field(default="Accountability Buddy", min_length=1, max_length=60)
    message: Optional[str] = Field(default=None, max_length=200)
    goal_id: Optional[uuid.UUID] = None


class BuddyReactionOut(BaseModel):
    id: uuid.UUID
    goal_id: Optional[uuid.UUID]
    emoji: str
    sender_name: str
    message: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}


class PublicShareOut(BaseModel):
    share_kind: str
    owner_first_name: str
    season_title: str
    week_number: int
    total_weeks: int
    consistency_score: float
    target_consistency: float
    goals: List[PublicGoalShareOut]
    reactions: List[BuddyReactionOut]
    updated_at: datetime
