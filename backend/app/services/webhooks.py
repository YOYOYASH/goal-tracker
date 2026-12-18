from __future__ import annotations

import json
import uuid
from datetime import datetime, timezone
from typing import Any, Dict

import httpx
from sqlalchemy.orm import Session

from app.core.security import decrypt_secret, sign_webhook_payload
from app.db.session import SessionLocal
from app.models.integrations import WebhookDelivery, WebhookSubscription


def dispatch_webhook_event_sync(
    user_id: uuid.UUID,
    event_type: str,
    payload: Dict[str, Any],
) -> None:
    """Deliver outbound webhook notifications synchronously in a FastAPI background task."""
    db: Session = SessionLocal()
    try:
        subs = (
            db.query(WebhookSubscription)
            .filter(
                WebhookSubscription.user_id == user_id,
                WebhookSubscription.is_active.is_(True),
            )
            .all()
        )
        if not subs:
            return

        envelope = {
            "event": event_type,
            "timestamp": datetime.now(timezone.utc).isoformat(),
            "data": payload,
        }
        body_bytes = json.dumps(envelope, default=str).encode("utf-8")

        with httpx.Client(timeout=5.0) as client:
            for sub in subs:
                try:
                    subscribed_events = json.loads(sub.events_json)
                except json.JSONDecodeError:
                    subscribed_events = []
                if subscribed_events and event_type not in subscribed_events:
                    continue

                headers = {
                    "Content-Type": "application/json",
                    "X-SPARK-Event": event_type,
                }
                secret = decrypt_secret(sub.secret_encrypted)
                if secret:
                    headers["X-SPARK-Signature"] = sign_webhook_payload(secret, body_bytes)

                status_code = None
                success = False
                err_msg = None
                try:
                    resp = client.post(sub.url, content=body_bytes, headers=headers)
                    status_code = resp.status_code
                    success = 200 <= resp.status_code < 300
                    if not success:
                        err_msg = resp.text[:300]
                except Exception as exc:
                    err_msg = str(exc)[:300]

                db.add(
                    WebhookDelivery(
                        subscription_id=sub.id,
                        event_type=event_type,
                        status_code=status_code,
                        success=success,
                        error_message=err_msg,
                    )
                )
        db.commit()
    finally:
        db.close()
