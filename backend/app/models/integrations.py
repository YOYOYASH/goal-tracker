from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import Boolean, ForeignKey, Integer, String, Text, UniqueConstraint, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TZDateTime
from app.models.user import utc_now


class UserIntegrationSettings(Base):
    __tablename__ = "user_integration_settings"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("users.id", ondelete="CASCADE"),
        unique=True,
        index=True,
        nullable=False,
    )
    llm_provider: Mapped[str | None] = mapped_column(String(32), nullable=True)
    llm_model: Mapped[str | None] = mapped_column(String(120), nullable=True)
    llm_base_url: Mapped[str | None] = mapped_column(String(255), nullable=True)
    llm_api_key_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)

    gcal_connected: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    gcal_access_token_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    gcal_refresh_token_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    gcal_token_expires_at: Mapped[datetime | None] = mapped_column(TZDateTime, nullable=True)
    gcal_spark_calendar_id: Mapped[str | None] = mapped_column(String(255), nullable=True)
    gcal_overlay_calendar_ids: Mapped[str] = mapped_column(
        Text, default='["primary"]', nullable=False
    )
    gcal_sync_token: Mapped[str | None] = mapped_column(String(255), nullable=True)
    gcal_ics_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    gcal_last_synced_at: Mapped[datetime | None] = mapped_column(TZDateTime, nullable=True)

    push_subscription_json: Mapped[str | None] = mapped_column(Text, nullable=True)
    email_reminders_enabled: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        TZDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    user = relationship("User", back_populates="integration_settings")


class ExternalCalendarEvent(Base):
    __tablename__ = "external_calendar_events"
    __table_args__ = (
        UniqueConstraint("user_id", "source", "calendar_id", "external_id", name="uq_ext_cal_event"),
    )

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    source: Mapped[str] = mapped_column(String(16), default="gcal", nullable=False)
    calendar_id: Mapped[str] = mapped_column(String(255), default="primary", nullable=False)
    external_id: Mapped[str] = mapped_column(String(255), nullable=False)
    title: Mapped[str] = mapped_column(String(255), nullable=False)
    start_time: Mapped[datetime] = mapped_column(TZDateTime, index=True, nullable=False)
    end_time: Mapped[datetime] = mapped_column(TZDateTime, index=True, nullable=False)
    is_all_day: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        TZDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )


class WebhookSubscription(Base):
    __tablename__ = "webhook_subscriptions"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    user_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True), ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False
    )
    name: Mapped[str] = mapped_column(String(80), default="Analytics Hook", nullable=False)
    url: Mapped[str] = mapped_column(String(500), nullable=False)
    secret_encrypted: Mapped[str | None] = mapped_column(Text, nullable=True)
    events_json: Mapped[str] = mapped_column(
        Text,
        default='["block.completed","block.skipped","block.fallback_activated","weekly_review.submitted"]',
        nullable=False,
    )
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    user = relationship("User", back_populates="webhooks")
    deliveries = relationship(
        "WebhookDelivery", back_populates="subscription", cascade="all, delete-orphan"
    )


class WebhookDelivery(Base):
    __tablename__ = "webhook_deliveries"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    subscription_id: Mapped[uuid.UUID] = mapped_column(
        Uuid(as_uuid=True),
        ForeignKey("webhook_subscriptions.id", ondelete="CASCADE"),
        index=True,
        nullable=False,
    )
    event_type: Mapped[str] = mapped_column(String(64), nullable=False)
    status_code: Mapped[int | None] = mapped_column(Integer, nullable=True)
    success: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    error_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)

    subscription = relationship("WebhookSubscription", back_populates="deliveries")
