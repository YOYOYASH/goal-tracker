from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, Enum, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TZDateTime
from app.models.enums import GoalStatus, SkipReason
from app.models.user import utc_now


class Goal(Base):
    __tablename__ = "goals"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    season_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("seasons.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    approach_statement: Mapped[str] = mapped_column(Text, nullable=False)
    wish_statement: Mapped[str | None] = mapped_column(Text, nullable=True)
    outcome_vision: Mapped[str | None] = mapped_column(Text, nullable=True)
    target_weekly_blocks: Mapped[int] = mapped_column(Integer, default=4, nullable=False)
    default_block_duration_mins: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    finish_line_date: Mapped[date] = mapped_column(Date, nullable=False)
    color_hex: Mapped[str] = mapped_column(String(7), nullable=False)
    icon_slug: Mapped[str] = mapped_column(String(50), default="target", nullable=False)
    status: Mapped[GoalStatus] = mapped_column(
        Enum(GoalStatus, native_enum=False, length=24),
        default=GoalStatus.ON_TRACK,
        nullable=False,
    )
    is_archived: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    season = relationship("Season", back_populates="goals")
    roadblock_plans = relationship(
        "RoadblockPlan", back_populates="goal", cascade="all, delete-orphan"
    )
    tasks = relationship("Task", back_populates="goal", cascade="all, delete-orphan")
    time_blocks = relationship("TimeBlock", back_populates="goal")
    block_series = relationship("BlockSeries", back_populates="goal")


class RoadblockPlan(Base):
    __tablename__ = "roadblock_plans"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    goal_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("goals.id", ondelete="CASCADE"), index=True, nullable=False
    )
    obstacle_trigger: Mapped[str] = mapped_column(Text, nullable=False)
    fallback_action: Mapped[str] = mapped_column(Text, nullable=False)
    fallback_duration_mins: Mapped[int] = mapped_column(Integer, default=15, nullable=False)
    trigger_category: Mapped[SkipReason | None] = mapped_column(
        Enum(SkipReason, native_enum=False, length=32), nullable=True
    )
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    goal = relationship("Goal", back_populates="roadblock_plans")


class SupportArea(Base):
    __tablename__ = "support_areas"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), nullable=False)
    description: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    color_hex: Mapped[str] = mapped_column(String(7), default="#64748B", nullable=False)
    icon_slug: Mapped[str] = mapped_column(String(50), default="inbox", nullable=False)
    is_default: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="support_areas")
    tasks = relationship("Task", back_populates="support_area")
    time_blocks = relationship("TimeBlock", back_populates="support_area")
    block_series = relationship("BlockSeries", back_populates="support_area")
