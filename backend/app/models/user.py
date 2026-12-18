from __future__ import annotations

import uuid
from datetime import datetime, timezone

from sqlalchemy import Boolean, String, Uuid
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.db.base import Base, TZDateTime


def utc_now() -> datetime:
    return datetime.now(timezone.utc)


class User(Base):
    __tablename__ = "users"

    id: Mapped[uuid.UUID] = mapped_column(Uuid(as_uuid=True), primary_key=True, default=uuid.uuid4)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    timezone: Mapped[str] = mapped_column(String(64), default="UTC", nullable=False)
    is_demo: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    created_at: Mapped[datetime] = mapped_column(TZDateTime, default=utc_now, nullable=False)
    updated_at: Mapped[datetime] = mapped_column(
        TZDateTime, default=utc_now, onupdate=utc_now, nullable=False
    )

    seasons = relationship("Season", back_populates="user", cascade="all, delete-orphan")
    support_areas = relationship("SupportArea", back_populates="user", cascade="all, delete-orphan")
    tasks = relationship("Task", back_populates="user", cascade="all, delete-orphan")
    time_blocks = relationship("TimeBlock", back_populates="user", cascade="all, delete-orphan")
    block_series = relationship("BlockSeries", back_populates="user", cascade="all, delete-orphan")
    integration_settings = relationship(
        "UserIntegrationSettings", back_populates="user", uselist=False, cascade="all, delete-orphan"
    )
    webhooks = relationship(
        "WebhookSubscription", back_populates="user", cascade="all, delete-orphan"
    )
