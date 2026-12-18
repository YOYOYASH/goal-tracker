from __future__ import annotations

from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.api.deps import get_current_user, resolve_user_season
from app.db.session import get_db
from app.models.integrations import UserIntegrationSettings
from app.models.user import User
from app.schemas.integrations import AICoachQueryRequest, AICoachResponse
from app.services.ai_coach import query_ai_coach

router = APIRouter(prefix="/coach", tags=["ai-coach"])


@router.post("/query", response_model=AICoachResponse)
async def ask_ai_coach(
    payload: AICoachQueryRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
):
    """Run read-only telemetry tools and generate an AI coaching audit (never modifies calendar)."""
    season = resolve_user_season(db, current_user)
    settings_row = (
        db.query(UserIntegrationSettings)
        .filter(UserIntegrationSettings.user_id == current_user.id)
        .first()
    )
    return await query_ai_coach(
        db=db,
        user=current_user,
        season=season,
        prompt=payload.prompt,
        quick_action=payload.quick_action,
        week_number=payload.week_number,
        settings_row=settings_row,
    )
