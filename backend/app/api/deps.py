from __future__ import annotations

import uuid
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from jwt import InvalidTokenError
from sqlalchemy.orm import Session

from app.core.security import decode_token
from app.db.session import get_db
from app.models.season import Season
from app.models.user import User
from app.services.cache import get_cached_user_profile, set_cached_user_profile

bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: Optional[HTTPAuthorizationCredentials] = Depends(bearer_scheme),
    db: Session = Depends(get_db),
) -> User:
    if not credentials or credentials.scheme.lower() != "bearer":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Authentication credentials required",
        )
    try:
        payload = decode_token(credentials.credentials)
    except InvalidTokenError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
        )

    if payload.get("type") != "access":
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid access token type",
        )

    try:
        user_id = uuid.UUID(str(payload.get("sub")))
    except ValueError:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Malformed token subject",
        )

    cached = get_cached_user_profile(user_id)
    if cached:
        return User(
            id=user_id,
            email=cached["email"],
            password_hash="",
            full_name=cached["full_name"],
            timezone=cached["timezone"],
            is_demo=bool(cached["is_demo"]),
            created_at=cached["created_at"],
        )

    user = db.query(User).filter(User.id == user_id).first()
    if not user:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="User not found",
        )
    set_cached_user_profile(user)
    return user


def resolve_user_season(
    db: Session,
    user: User,
    season_id: Optional[uuid.UUID] = None,
) -> Season:
    query = db.query(Season).filter(Season.user_id == user.id)
    if season_id:
        season = query.filter(Season.id == season_id).first()
    else:
        season = query.filter(Season.is_active.is_(True)).order_by(Season.created_at.desc()).first()
        if not season:
            season = query.order_by(Season.created_at.desc()).first()

    if not season:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail="No Season found. Create a 12-week Season to begin.",
        )
    return season
