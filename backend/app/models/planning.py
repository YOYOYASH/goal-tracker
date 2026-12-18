from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, Enum, ForeignKey, Integer, String, Text, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TZDateTime
from app.models.enums import BlockState, EnergyLevel, SkipReason
from app.models.user import utc_now


class Task(Base):
    __tablename__ = "tasks"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    goal_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("goals.id", ondelete="CASCADE"), index=True, nullable=True
    )
    support_area_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("support_areas.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    estimated_minutes: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    energy_level: Mapped[EnergyLevel] = mapped_column(
        Enum(EnergyLevel, native_enum=False, length=16),
        default=EnergyLevel.MEDIUM,
        nullable=False,
    )
    is_completed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="tasks")
    goal = relationship("Goal", back_populates="tasks")
    support_area = relationship("SupportArea", back_populates="tasks")
    time_blocks = relationship("TimeBlock", back_populates="task")


class BlockSeries(Base):
    """Recurring implementation intention template materialized per week."""

    __tablename__ = "block_series"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    goal_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    support_area_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("support_areas.id", ondelete="SET NULL"), nullable=True
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    days_of_week: Mapped[str] = mapped_column(String(64), default="[0,2,4]", nullable=False)
    local_start_time: Mapped[str] = mapped_column(String(5), default="09:00", nullable=False)
    duration_mins: Mapped[int] = mapped_column(Integer, default=60, nullable=False)
    energy_level: Mapped[EnergyLevel] = mapped_column(
        Enum(EnergyLevel, native_enum=False, length=16),
        default=EnergyLevel.HIGH,
        nullable=False,
    )
    where_statement: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    what_statement: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="block_series")
    goal = relationship("Goal", back_populates="block_series")
    support_area = relationship("SupportArea", back_populates="block_series")
    time_blocks = relationship("TimeBlock", back_populates="series")


class TimeBlock(Base):
    __tablename__ = "time_blocks"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    task_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("tasks.id", ondelete="SET NULL"), index=True, nullable=True
    )
    goal_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("goals.id", ondelete="SET NULL"), index=True, nullable=True
    )
    support_area_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("support_areas.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    series_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("block_series.id", ondelete="SET NULL"),
        index=True,
        nullable=True,
    )
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    start_time: Mapped[datetime] = mapped_column(TZDateTime, index=True, nullable=False)
    end_time: Mapped[datetime] = mapped_column(TZDateTime, index=True, nullable=False)
    energy_level: Mapped[EnergyLevel] = mapped_column(
        Enum(EnergyLevel, native_enum=False, length=16),
        default=EnergyLevel.MEDIUM,
        nullable=False,
    )
    state: Mapped[BlockState] = mapped_column(
        Enum(BlockState, native_enum=False, length=16),
        default=BlockState.PLANNED,
        nullable=False,
    )
    is_fallback: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    fallback_roadblock_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("roadblock_plans.id", ondelete="SET NULL"), nullable=True
    )
    original_duration_mins: Mapped[int | None] = mapped_column(Integer, nullable=True)
    skip_reason: Mapped[SkipReason | None] = mapped_column(
        Enum(SkipReason, native_enum=False, length=32), nullable=True
    )
    skip_notes: Mapped[str | None] = mapped_column(Text, nullable=True)
    where_statement: Mapped[str] = mapped_column(String(255), default="", nullable=False)
    what_statement: Mapped[str] = mapped_column(String(255), default="", nullable=False)

    gcal_event_id: Mapped[str | None] = mapped_column(String(255), index=True, nullable=True)
    gcal_calendar_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    gcal_etag: Mapped[str | None] = mapped_column(String(128), nullable=True)
    last_synced_at: Mapped[datetime | None] = mapped_column(TZDateTime, nullable=True)

    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        TZDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    user = relationship("User", back_populates="time_blocks")
    task = relationship("Task", back_populates="time_blocks")
    goal = relationship("Goal", back_populates="time_blocks")
    support_area = relationship("SupportArea", back_populates="time_blocks")
    series = relationship("BlockSeries", back_populates="time_blocks")
