from __future__ import annotations

import uuid
from datetime import date, datetime

from sqlalchemy import Boolean, Date, Float, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TZDateTime
from app.models.user import utc_now


class Season(Base):
    __tablename__ = "seasons"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    title: Mapped[str] = mapped_column(String(100), nullable=False)
    start_date: Mapped[date] = mapped_column(Date, nullable=False)
    end_date: Mapped[date] = mapped_column(Date, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)
    share_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="seasons")
    goals = relationship(
        "Goal", back_populates="season", cascade="all, delete-orphan", order_by="Goal.sort_order"
    )
    weekly_reviews = relationship(
        "WeeklyReview", back_populates="season", cascade="all, delete-orphan"
    )
    buddy_reactions = relationship(
        "BuddyReaction", back_populates="season", cascade="all, delete-orphan"
    )


class WeeklyReview(Base):
    __tablename__ = "weekly_reviews"
    __table_args__ = (UniqueConstraint("season_id", "week_number", name="uq_season_week"),)

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    season_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("seasons.id", ondelete="CASCADE"), index=True, nullable=False
    )
    week_number: Mapped[int] = mapped_column(Integer, nullable=False)
    week_start_date: Mapped[date] = mapped_column(Date, nullable=False)
    week_end_date: Mapped[date] = mapped_column(Date, nullable=False)
    consistency_score: Mapped[float] = mapped_column(Float, default=0.0, nullable=False)
    planned_blocks_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    completed_blocks_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    fallback_completed_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    skipped_blocks_count: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    goal_health_snapshot: Mapped[str] = mapped_column(Text, default="[]", nullable=False)
    friction_summary: Mapped[str] = mapped_column(Text, default="", nullable=False)
    adjustment_plan: Mapped[str] = mapped_column(Text, default="", nullable=False)
    is_submitted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    submitted_at: Mapped[datetime | None] = mapped_column(TZDateTime, nullable=True)
    share_token: Mapped[str | None] = mapped_column(String(64), unique=True, index=True, nullable=True)
    share_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    season = relationship("Season", back_populates="weekly_reviews")
    buddy_reactions = relationship(
        "BuddyReaction", back_populates="weekly_review", cascade="all, delete-orphan"
    )


class BuddyReaction(Base):
    __tablename__ = "buddy_reactions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    season_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("seasons.id", ondelete="CASCADE"), index=True, nullable=True
    )
    weekly_review_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("weekly_reviews.id", ondelete="CASCADE"),
        index=True,
        nullable=True,
    )
    goal_id: Mapped[uuid.UUID | None] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("goals.id", ondelete="SET NULL"), nullable=True
    )
    emoji: Mapped[str] = mapped_column(String(16), nullable=False)
    sender_name: Mapped[str] = mapped_column(
        String(60), default="Accountability Buddy", nullable=False
    )
    message: Mapped[str | None] = mapped_column(String(200), nullable=True)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    season = relationship("Season", back_populates="buddy_reactions")
    weekly_review = relationship("WeeklyReview", back_populates="buddy_reactions")
