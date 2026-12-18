from __future__ import annotations

import uuid
from datetime import datetime
from typing import Any, Dict, List, Literal, Optional

from pydantic import BaseModel, Field


class IntegrationSettingsOut(BaseModel):
    llm_provider: Optional[str] = None
    llm_model: Optional[str] = None
    llm_base_url: Optional[str] = None
    has_llm_key: bool = False
    server_default_llm_available: bool = False

    gcal_connected: bool = False
    gcal_oauth_configured: bool = False
    gcal_spark_calendar_id: Optional[str] = None
    gcal_overlay_calendar_ids: List[str] = ["primary"]
    gcal_ics_url: Optional[str] = None
    gcal_last_synced_at: Optional[datetime] = None

    email_reminders_enabled: bool = False
    has_push_subscription: bool = False


class IntegrationSettingsUpdate(BaseModel):
    llm_provider: Optional[Literal["gemini", "openai", "anthropic", "openai_compatible"]] = None
    llm_model: Optional[str] = Field(default=None, max_length=120)
    llm_base_url: Optional[str] = Field(default=None, max_length=255)
    llm_api_key: Optional[str] = Field(default=None, max_length=500)
    clear_llm_key: bool = False

    gcal_spark_calendar_id: Optional[str] = Field(default=None, max_length=255)
    gcal_overlay_calendar_ids: Optional[List[str]] = None
    gcal_ics_url: Optional[str] = Field(default=None, max_length=1000)

    email_reminders_enabled: Optional[bool] = None
    push_subscription_json: Optional[str] = None


class AICoachQueryRequest(BaseModel):
    prompt: Optional[str] = Field(default=None, max_length=2000)
    quick_action: Optional[
        Literal["audit_week", "where_time_went", "off_track_goals", "friction_diagnostic"]
    ] = None
    week_number: Optional[int] = Field(default=None, ge=1, le=12)


class AICoachToolCallOut(BaseModel):
    tool_name: str
    summary: str
    data: Dict[str, Any]


class AICoachResponse(BaseModel):
    answer: str
    mode: Literal["llm", "deterministic"]
    tool_calls: List[AICoachToolCallOut]


class WebhookCreate(BaseModel):
    name: str = Field(default="Analytics Hook", min_length=1, max_length=80)
    url: str = Field(min_length=8, max_length=500)
    secret: Optional[str] = Field(default=None, max_length=256)
    events: List[str] = Field(
        default_factory=lambda: [
            "block.completed",
            "block.skipped",
            "block.fallback_activated",
            "weekly_review.submitted",
        ]
    )


class WebhookUpdate(BaseModel):
    name: Optional[str] = Field(default=None, min_length=1, max_length=80)
    url: Optional[str] = Field(default=None, min_length=8, max_length=500)
    secret: Optional[str] = Field(default=None, max_length=256)
    events: Optional[List[str]] = None
    is_active: Optional[bool] = None


class WebhookOut(BaseModel):
    id: uuid.UUID
    name: str
    url: str
    has_secret: bool
    events: List[str]
    is_active: bool
    created_at: datetime


class WebhookDeliveryOut(BaseModel):
    id: uuid.UUID
    subscription_id: uuid.UUID
    event_type: str
    status_code: Optional[int]
    success: bool
    error_message: Optional[str]
    created_at: datetime

    model_config = {"from_attributes": True}
