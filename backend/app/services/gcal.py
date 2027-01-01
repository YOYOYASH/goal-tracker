from __future__ import annotations

import json
import uuid
from datetime import date, datetime, time, timedelta, timezone
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

import httpx
from icalendar import Calendar
from sqlalchemy.orm import Session

from app.core.config import get_settings
from app.core.security import decrypt_secret, encrypt_secret
from app.models.integrations import ExternalCalendarEvent, UserIntegrationSettings
from app.models.planning import TimeBlock
from app.models.user import User

GOOGLE_AUTH_URL = "https://accounts.google.com/o/oauth2/v2/auth"
GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token"
GOOGLE_CALENDAR_API = "https://www.googleapis.com/calendar/v3"
GOOGLE_CALENDAR_SCOPES = "https://www.googleapis.com/auth/calendar"


def is_gcal_oauth_configured() -> bool:
    cfg = get_settings()
    return bool(cfg.google_client_id and cfg.google_client_secret)


def build_gcal_auth_url(state_token: str, redirect_uri: Optional[str] = None) -> str:
    cfg = get_settings()
    params = {
        "client_id": cfg.google_client_id,
        "redirect_uri": redirect_uri or cfg.google_redirect_uri,
        "response_type": "code",
        "scope": GOOGLE_CALENDAR_SCOPES,
        "access_type": "offline",
        "prompt": "consent",
        "state": state_token,
    }
    return f"{GOOGLE_AUTH_URL}?{urlencode(params)}"


async def exchange_gcal_code(code: str, redirect_uri: Optional[str] = None) -> Dict[str, Any]:
    cfg = get_settings()
    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "code": code,
                "client_id": cfg.google_client_id,
                "client_secret": cfg.google_client_secret,
                "redirect_uri": redirect_uri or cfg.google_redirect_uri,
                "grant_type": "authorization_code",
            },
        )
        resp.raise_for_status()
        return resp.json()


async def _refresh_access_token(
    db: Session, settings_row: UserIntegrationSettings
) -> Optional[str]:
    cfg = get_settings()
    access_token = decrypt_secret(settings_row.gcal_access_token_encrypted)
    refresh_token = decrypt_secret(settings_row.gcal_refresh_token_encrypted)
    now = datetime.now(timezone.utc)

    if (
        access_token
        and settings_row.gcal_token_expires_at
        and settings_row.gcal_token_expires_at > now + timedelta(minutes=2)
    ):
        return access_token

    if not refresh_token or not is_gcal_oauth_configured():
        return access_token

    async with httpx.AsyncClient(timeout=15.0) as client:
        resp = await client.post(
            GOOGLE_TOKEN_URL,
            data={
                "client_id": cfg.google_client_id,
                "client_secret": cfg.google_client_secret,
                "refresh_token": refresh_token,
                "grant_type": "refresh_token",
            },
        )
        if resp.status_code != 200:
            return access_token
        data = resp.json()
        new_access = data.get("access_token")
        expires_in = int(data.get("expires_in", 3600))
        if new_access:
            settings_row.gcal_access_token_encrypted = encrypt_secret(new_access)
            settings_row.gcal_token_expires_at = now + timedelta(seconds=expires_in)
            db.commit()
            return new_access
    return access_token


async def ensure_spark_calendar(
    db: Session, settings_row: UserIntegrationSettings, access_token: str
) -> str:
    """Find or create a dedicated 'SPARK' secondary Google Calendar."""
    if settings_row.gcal_spark_calendar_id:
        return settings_row.gcal_spark_calendar_id

    headers = {"Authorization": f"Bearer {access_token}"}
    async with httpx.AsyncClient(timeout=15.0) as client:
        list_resp = await client.get(f"{GOOGLE_CALENDAR_API}/users/me/calendarList", headers=headers)
        if list_resp.status_code == 200:
            for cal in list_resp.json().get("items", []):
                if cal.get("summary") == "SPARK Time Blocks":
                    settings_row.gcal_spark_calendar_id = cal["id"]
                    db.commit()
                    return cal["id"]

        create_resp = await client.post(
            f"{GOOGLE_CALENDAR_API}/calendars",
            headers=headers,
            json={
                "summary": "SPARK Time Blocks",
                "description": "Dedicated two-way sync calendar for SPARK Goal & Time-Blocking blocks.",
            },
        )
        create_resp.raise_for_status()
        cal_id = create_resp.json()["id"]
        settings_row.gcal_spark_calendar_id = cal_id
        db.commit()
        return cal_id


async def push_block_to_gcal(
    db: Session, settings_row: Optional[UserIntegrationSettings], block: TimeBlock
) -> None:
    if not settings_row or not settings_row.gcal_connected:
        return
    access_token = await _refresh_access_token(db, settings_row)
    if not access_token:
        return

    cal_id = await ensure_spark_calendar(db, settings_row, access_token)
    headers = {"Authorization": f"Bearer {access_token}", "Content-Type": "application/json"}
    event_body = {
        "summary": f"[{block.energy_level.value}] {block.title}",
        "description": (
            f"State: {block.state.value}\n"
            f"Where: {block.where_statement}\n"
            f"What: {block.what_statement}"
        ).strip(),
        "start": {"dateTime": block.start_time.astimezone(timezone.utc).isoformat()},
        "end": {"dateTime": block.end_time.astimezone(timezone.utc).isoformat()},
        "extendedProperties": {
            "private": {
                "spark_block_id": str(block.id),
                "spark_state": block.state.value,
                "spark_energy": block.energy_level.value,
            }
        },
    }

    async with httpx.AsyncClient(timeout=15.0) as client:
        if block.gcal_event_id:
            resp = await client.patch(
                f"{GOOGLE_CALENDAR_API}/calendars/{cal_id}/events/{block.gcal_event_id}",
                headers=headers,
                json=event_body,
            )
            if resp.status_code == 404:
                block.gcal_event_id = None
            elif resp.is_success:
                data = resp.json()
                block.gcal_etag = data.get("etag")
                block.last_synced_at = datetime.now(timezone.utc)
                db.commit()
                return

        resp = await client.post(
            f"{GOOGLE_CALENDAR_API}/calendars/{cal_id}/events",
            headers=headers,
            json=event_body,
        )
        if resp.is_success:
            data = resp.json()
            block.gcal_event_id = data.get("id")
            block.gcal_calendar_id = cal_id
            block.gcal_etag = data.get("etag")
            block.last_synced_at = datetime.now(timezone.utc)
            db.commit()


async def delete_block_from_gcal(
    db: Session, settings_row: Optional[UserIntegrationSettings], gcal_event_id: Optional[str], gcal_calendar_id: Optional[str]
) -> None:
    if not settings_row or not settings_row.gcal_connected or not gcal_event_id:
        return
    access_token = await _refresh_access_token(db, settings_row)
    if not access_token:
        return
    cal_id = gcal_calendar_id or settings_row.gcal_spark_calendar_id
    if not cal_id:
        return
    async with httpx.AsyncClient(timeout=15.0) as client:
        await client.delete(
            f"{GOOGLE_CALENDAR_API}/calendars/{cal_id}/events/{gcal_event_id}",
            headers={"Authorization": f"Bearer {access_token}"},
        )


def parse_ics_events(ics_text: str) -> List[Dict[str, Any]]:
    """Parse an ICS feed string into normalized external overlay event dicts."""
    cal = Calendar.from_ical(ics_text)
    events: List[Dict[str, Any]] = []
    for comp in cal.walk():
        if comp.name != "VEVENT":
            continue
        uid = str(comp.get("UID") or uuid.uuid4())
        summary = str(comp.get("SUMMARY") or "Busy")
        dtstart = comp.get("DTSTART")
        dtend = comp.get("DTEND")
        if not dtstart:
            continue
        start_val = dtstart.dt
        end_val = dtend.dt if dtend else start_val

        is_all_day = isinstance(start_val, date) and not isinstance(start_val, datetime)
        if is_all_day:
            start_dt = datetime.combine(start_val, time.min, tzinfo=timezone.utc)
            end_dt = datetime.combine(
                end_val if isinstance(end_val, date) else start_val + timedelta(days=1),
                time.min,
                tzinfo=timezone.utc,
            )
            if end_dt <= start_dt:
                end_dt = start_dt + timedelta(days=1)
        else:
            start_dt = (
                start_val.replace(tzinfo=timezone.utc)
                if start_val.tzinfo is None
                else start_val.astimezone(timezone.utc)
            )
            if isinstance(end_val, datetime):
                end_dt = (
                    end_val.replace(tzinfo=timezone.utc)
                    if end_val.tzinfo is None
                    else end_val.astimezone(timezone.utc)
                )
            else:
                end_dt = start_dt + timedelta(hours=1)
            if end_dt <= start_dt:
                end_dt = start_dt + timedelta(minutes=30)

        events.append(
            {
                "external_id": uid[:250],
                "title": summary[:250],
                "start_time": start_dt,
                "end_time": end_dt,
                "is_all_day": is_all_day,
            }
        )
    return events


async def _list_gcal_events_paginated(
    client: httpx.AsyncClient,
    cal_id: str,
    headers: Dict[str, str],
    window_min: str,
    window_max: str,
    show_deleted: bool = False,
) -> tuple[bool, List[Dict[str, Any]]]:
    """Fetch all events in [window_min, window_max] across pages. Returns (complete, items)."""
    items: List[Dict[str, Any]] = []
    page_token: Optional[str] = None
    while True:
        params: Dict[str, Any] = {
            "timeMin": window_min,
            "timeMax": window_max,
            "singleEvents": "true",
            "maxResults": 250,
            "showDeleted": "true" if show_deleted else "false",
        }
        if page_token:
            params["pageToken"] = page_token
        resp = await client.get(
            f"{GOOGLE_CALENDAR_API}/calendars/{cal_id}/events",
            headers=headers,
            params=params,
        )
        if not resp.is_success:
            return False, items
        body = resp.json()
        items.extend(body.get("items", []))
        page_token = body.get("nextPageToken")
        if not page_token:
            return True, items


async def sync_calendar_for_user(
    db: Session, user: User, settings_row: UserIntegrationSettings
) -> Dict[str, Any]:
    """Run two-way Google Calendar sync (dedicated SPARK calendar + overlay calendars) and ICS fallback."""
    pushed = 0
    pulled_updates = 0
    pulled_deletions = 0
    overlay_events_synced = 0
    now = datetime.now(timezone.utc)
    window_min_dt = now - timedelta(days=14)
    window_max_dt = now + timedelta(days=45)
    window_min = window_min_dt.isoformat()
    window_max = window_max_dt.isoformat()

    if settings_row.gcal_connected:
        access_token = await _refresh_access_token(db, settings_row)
        if access_token:
            cal_id = await ensure_spark_calendar(db, settings_row, access_token)
            headers = {"Authorization": f"Bearer {access_token}"}

            async with httpx.AsyncClient(timeout=20.0) as client:
                # 1) Pull updates AND remote deletions from the dedicated SPARK Google Calendar first
                fetch_ok, spark_items = await _list_gcal_events_paginated(
                    client,
                    cal_id,
                    headers,
                    window_min,
                    window_max,
                    show_deleted=True,
                )
                if fetch_ok:
                    active_gcal_ids: set[str] = set()
                    cancelled_gcal_ids: set[str] = set()

                    for item in spark_items:
                        evt_id = item.get("id")
                        if item.get("status") == "cancelled":
                            if evt_id:
                                cancelled_gcal_ids.add(evt_id)
                            continue
                        if evt_id:
                            active_gcal_ids.add(evt_id)

                        ext_props = item.get("extendedProperties", {}).get("private", {})
                        spark_id = ext_props.get("spark_block_id")
                        block = None
                        if spark_id:
                            try:
                                block_uuid = uuid.UUID(spark_id)
                                block = (
                                    db.query(TimeBlock)
                                    .filter(TimeBlock.id == block_uuid, TimeBlock.user_id == user.id)
                                    .first()
                                )
                            except ValueError:
                                block = None
                        if not block and evt_id:
                            block = (
                                db.query(TimeBlock)
                                .filter(
                                    TimeBlock.user_id == user.id,
                                    TimeBlock.gcal_event_id == evt_id,
                                )
                                .first()
                            )
                        if not block:
                            continue

                        s_raw = item.get("start", {}).get("dateTime")
                        e_raw = item.get("end", {}).get("dateTime")
                        if s_raw and e_raw:
                            new_start = datetime.fromisoformat(s_raw.replace("Z", "+00:00")).astimezone(timezone.utc)
                            new_end = datetime.fromisoformat(e_raw.replace("Z", "+00:00")).astimezone(timezone.utc)
                            if new_start != block.start_time or new_end != block.end_time:
                                block.start_time = new_start
                                block.end_time = new_end
                                block.last_synced_at = now
                                pulled_updates += 1

                    # Delete local SPARK blocks whose Google Calendar event was deleted/cancelled on another device
                    synced_local_blocks = (
                        db.query(TimeBlock)
                        .filter(
                            TimeBlock.user_id == user.id,
                            TimeBlock.gcal_event_id.is_not(None),
                            TimeBlock.start_time >= window_min_dt,
                            TimeBlock.start_time <= window_max_dt,
                        )
                        .all()
                    )
                    for local_block in synced_local_blocks:
                        if local_block.gcal_calendar_id and local_block.gcal_calendar_id != cal_id:
                            continue
                        if (
                            local_block.gcal_event_id in cancelled_gcal_ids
                            or local_block.gcal_event_id not in active_gcal_ids
                        ):
                            db.delete(local_block)
                            pulled_deletions += 1
                    if pulled_deletions:
                        db.flush()

                # 2) Pull overlay events (primary + user-selected calendars) as read-only busy blocks
                try:
                    overlay_ids = json.loads(settings_row.gcal_overlay_calendar_ids or '["primary"]')
                except json.JSONDecodeError:
                    overlay_ids = ["primary"]

                for ov_cal_id in overlay_ids:
                    if ov_cal_id == cal_id:
                        continue
                    ov_ok, ov_items = await _list_gcal_events_paginated(
                        client,
                        ov_cal_id,
                        headers,
                        window_min,
                        window_max,
                        show_deleted=False,
                    )
                    if not ov_ok:
                        continue
                    db.query(ExternalCalendarEvent).filter(
                        ExternalCalendarEvent.user_id == user.id,
                        ExternalCalendarEvent.source == "gcal",
                        ExternalCalendarEvent.calendar_id == ov_cal_id,
                    ).delete()
                    for item in ov_items:
                        if item.get("status") == "cancelled":
                            continue
                        start_obj = item.get("start", {})
                        end_obj = item.get("end", {})
                        if "dateTime" in start_obj and "dateTime" in end_obj:
                            st = datetime.fromisoformat(start_obj["dateTime"].replace("Z", "+00:00")).astimezone(timezone.utc)
                            en = datetime.fromisoformat(end_obj["dateTime"].replace("Z", "+00:00")).astimezone(timezone.utc)
                            all_day = False
                        elif "date" in start_obj and "date" in end_obj:
                            st = datetime.combine(date.fromisoformat(start_obj["date"]), time.min, tzinfo=timezone.utc)
                            en = datetime.combine(date.fromisoformat(end_obj["date"]), time.min, tzinfo=timezone.utc)
                            all_day = True
                        else:
                            continue

                        db.add(
                            ExternalCalendarEvent(
                                user_id=user.id,
                                source="gcal",
                                calendar_id=ov_cal_id,
                                external_id=str(item.get("id", uuid.uuid4()))[:250],
                                title=str(item.get("summary") or "Busy")[:250],
                                start_time=st,
                                end_time=en,
                                is_all_day=all_day,
                            )
                        )
                        overlay_events_synced += 1

            # 3) Push newly created local SPARK blocks (gcal_event_id is None)
            unsynced = (
                db.query(TimeBlock)
                .filter(
                    TimeBlock.user_id == user.id,
                    TimeBlock.gcal_event_id.is_(None),
                    TimeBlock.start_time >= window_min_dt,
                )
                .all()
            )
            for block in unsynced:
                await push_block_to_gcal(db, settings_row, block)
                if block.gcal_event_id:
                    pushed += 1

    # 4) ICS feed URL fallback / supplementary overlay
    if settings_row.gcal_ics_url:
        async with httpx.AsyncClient(timeout=15.0) as client:
            ics_resp = await client.get(settings_row.gcal_ics_url)
            if ics_resp.is_success:
                parsed = parse_ics_events(ics_resp.text)
                db.query(ExternalCalendarEvent).filter(
                    ExternalCalendarEvent.user_id == user.id,
                    ExternalCalendarEvent.source == "ics",
                ).delete()
                for ev in parsed:
                    db.add(
                        ExternalCalendarEvent(
                            user_id=user.id,
                            source="ics",
                            calendar_id="ics_feed",
                            external_id=ev["external_id"],
                            title=ev["title"],
                            start_time=ev["start_time"],
                            end_time=ev["end_time"],
                            is_all_day=ev["is_all_day"],
                        )
                    )
                    overlay_events_synced += 1

    settings_row.gcal_last_synced_at = now
    db.commit()
    from app.services.cache import bump_user_namespace

    bump_user_namespace(user.id, "planning", "settings")
    return {
        "pushed_blocks": pushed,
        "pulled_block_updates": pulled_updates,
        "pulled_block_deletions": pulled_deletions,
        "overlay_events_synced": overlay_events_synced,
        "synced_at": now.isoformat(),
    }
