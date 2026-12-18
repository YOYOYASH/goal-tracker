from __future__ import annotations

from datetime import date, datetime, timedelta, timezone

from app.core.security import decrypt_secret, encrypt_secret, sign_webhook_payload
from app.services.gcal import parse_ics_events


def _register_and_headers(client, email="alex@example.com", tz="UTC"):
    resp = client.post(
        "/api/auth/register",
        json={
            "email": email,
            "password": "StrongPassword123!",
            "full_name": "Alex Builder",
            "timezone": tz,
        },
    )
    assert resp.status_code == 201, resp.text
    token = resp.json()["access_token"]
    return {"Authorization": f"Bearer {token}"}


def test_aes256_encryption_roundtrip():
    secret = "sk-test-super-secret-llm-api-key-999"
    enc = encrypt_secret(secret)
    assert enc is not None
    assert enc.startswith("v1:")
    assert secret not in enc
    assert decrypt_secret(enc) == secret


def test_approach_framing_and_soft_goal_limit(client):
    headers = _register_and_headers(client)

    af = client.post(
        "/api/goals/approach-framing",
        headers=headers,
        json={"text": "Stop eating junk food at night", "use_llm": False},
    )
    assert af.status_code == 200
    data = af.json()
    assert data["is_avoidance"] is True
    assert "stop" in data["matched_terms"]
    assert len(data["suggestions"]) >= 1

    today = date.today()
    s_resp = client.post(
        "/api/seasons",
        headers=headers,
        json={"title": "Q1 Sprint", "start_date": today.isoformat()},
    )
    assert s_resp.status_code == 201
    season_id = s_resp.json()["id"]

    for i in range(5):
        g = client.post(
            "/api/goals",
            headers=headers,
            json={
                "season_id": season_id,
                "title": f"Goal {i + 1}",
                "approach_statement": f"Complete 3 focused sessions for Goal {i + 1}",
                "target_weekly_blocks": 3,
                "default_block_duration_mins": 60,
                "color_hex": "#2563EB",
                "roadblock_plans": [
                    {
                        "obstacle_trigger": "Low evening energy",
                        "fallback_action": "Do a 15m starter pass",
                        "fallback_duration_mins": 15,
                    }
                ],
            },
        )
        assert g.status_code == 201, g.text

    g6_warn = client.post(
        "/api/goals",
        headers=headers,
        json={
            "season_id": season_id,
            "title": "Goal 6",
            "approach_statement": "Write 2 notes weekly",
            "roadblock_plans": [
                {
                    "obstacle_trigger": "Distraction",
                    "fallback_action": "15m outline",
                    "fallback_duration_mins": 15,
                }
            ],
        },
    )
    assert g6_warn.status_code == 409
    assert g6_warn.json()["detail"]["code"] == "GOAL_SOFT_LIMIT"

    g6_ok = client.post(
        "/api/goals",
        headers=headers,
        json={
            "season_id": season_id,
            "title": "Goal 6",
            "approach_statement": "Write 2 notes weekly",
            "acknowledge_soft_limit": True,
            "roadblock_plans": [
                {
                    "obstacle_trigger": "Distraction",
                    "fallback_action": "15m outline",
                    "fallback_duration_mins": 15,
                }
            ],
        },
    )
    assert g6_ok.status_code == 201


def test_woop_fallback_consistency_score_and_support_area_isolation(client):
    headers = _register_and_headers(client)
    monday = date.today() - timedelta(days=date.today().weekday())
    s_resp = client.post(
        "/api/seasons",
        headers=headers,
        json={"title": "Focus Season", "start_date": monday.isoformat()},
    )
    season_id = s_resp.json()["id"]

    g_resp = client.post(
        "/api/goals",
        headers=headers,
        json={
            "season_id": season_id,
            "title": "Deep Coding",
            "approach_statement": "Build 4 architecture modules per week",
            "target_weekly_blocks": 4,
            "default_block_duration_mins": 60,
            "roadblock_plans": [
                {
                    "obstacle_trigger": "Afternoon fatigue",
                    "fallback_action": "Write one unit test for 15 minutes",
                    "fallback_duration_mins": 15,
                    "trigger_category": "LOW_ENERGY",
                }
            ],
        },
    )
    goal_id = g_resp.json()["id"]

    areas = client.get("/api/support-areas", headers=headers).json()
    assert len(areas) == 3
    admin_id = areas[1]["id"]

    base_past = datetime.now(timezone.utc) - timedelta(hours=6)
    base_past = base_past.replace(minute=0, second=0, microsecond=0)

    b1 = client.post(
        "/api/time-blocks",
        headers=headers,
        json={
            "title": "Module A",
            "goal_id": goal_id,
            "start_time": base_past.isoformat(),
            "end_time": (base_past + timedelta(minutes=60)).isoformat(),
            "energy_level": "HIGH",
        },
    ).json()
    client.patch(f"/api/time-blocks/{b1['id']}", headers=headers, json={"state": "COMPLETED"})

    b2 = client.post(
        "/api/time-blocks",
        headers=headers,
        json={
            "title": "Module B",
            "goal_id": goal_id,
            "start_time": (base_past + timedelta(hours=1)).isoformat(),
            "end_time": (base_past + timedelta(hours=2)).isoformat(),
            "energy_level": "HIGH",
        },
    ).json()
    fb = client.post(
        f"/api/time-blocks/{b2['id']}/skip",
        headers=headers,
        json={"action": "USE_FALLBACK", "skip_reason": "LOW_ENERGY"},
    )
    assert fb.status_code == 200
    fb_block = fb.json()["block"]
    assert fb_block["is_fallback"] is True
    assert fb_block["state"] == "PLANNED"
    assert (
        datetime.fromisoformat(fb_block["end_time"]) - datetime.fromisoformat(fb_block["start_time"])
    ) == timedelta(minutes=15)
    client.patch(f"/api/time-blocks/{b2['id']}", headers=headers, json={"state": "COMPLETED"})

    b3 = client.post(
        "/api/time-blocks",
        headers=headers,
        json={
            "title": "Module C",
            "goal_id": goal_id,
            "start_time": (base_past + timedelta(hours=2)).isoformat(),
            "end_time": (base_past + timedelta(hours=3)).isoformat(),
            "energy_level": "MEDIUM",
        },
    ).json()
    client.post(
        f"/api/time-blocks/{b3['id']}/skip",
        headers=headers,
        json={"action": "SKIP", "skip_reason": "DISTRACTION"},
    )

    future = datetime.now(timezone.utc) + timedelta(hours=4)
    future = future.replace(minute=0, second=0, microsecond=0)
    if future.date() == base_past.date() or future.weekday() >= base_past.weekday():
        client.post(
            "/api/time-blocks",
            headers=headers,
            json={
                "title": "Future Module D",
                "goal_id": goal_id,
                "start_time": future.isoformat(),
                "end_time": (future + timedelta(minutes=60)).isoformat(),
                "energy_level": "HIGH",
            },
        )

    b_sup = client.post(
        "/api/time-blocks",
        headers=headers,
        json={
            "title": "Pay utility bills",
            "support_area_id": admin_id,
            "start_time": (base_past + timedelta(hours=3)).isoformat(),
            "end_time": (base_past + timedelta(hours=4)).isoformat(),
            "energy_level": "LOW",
        },
    ).json()
    client.post(
        f"/api/time-blocks/{b_sup['id']}/skip",
        headers=headers,
        json={"action": "SKIP", "skip_reason": "LOW_ENERGY"},
    )

    tel = client.get("/api/telemetry/weekly?week_number=1", headers=headers).json()
    assert tel["completed_blocks"] == 1
    assert tel["fallback_completed_blocks"] == 1
    assert tel["skipped_blocks"] == 1
    assert tel["actioned_or_elapsed_blocks"] == 3
    assert tel["consistency_score"] == 66.7
    assert tel["support_area_hours"] == 1.0


def test_demo_seed_coach_share_redaction_ws_and_exports(client):
    demo = client.post("/api/auth/demo", json={"timezone": "UTC"})
    assert demo.status_code == 200
    headers = {"Authorization": f"Bearer {demo.json()['access_token']}"}

    seasons = client.get("/api/seasons", headers=headers).json()
    assert len(seasons) >= 1
    season = seasons[0]
    share_token = season["share_token"]
    assert share_token is not None

    pub = client.get(f"/api/share/{share_token}")
    assert pub.status_code == 200
    pub_data = pub.json()
    assert pub_data["owner_first_name"] == "Alex"
    assert len(pub_data["goals"]) == 4
    assert "Home desk, phone in hallway" not in pub.text
    assert "Morning Deep Work" not in pub.text

    # WebSocket real-time buddy reaction broadcast
    with client.websocket_connect(f"/api/ws/share/{share_token}") as ws:
        react = client.post(
            f"/api/share/{share_token}/reactions",
            json={"emoji": "🔥", "sender_name": "Sam", "message": "Keep crushing Week 4!"},
        )
        assert react.status_code == 201
        ws_msg = ws.receive_json()
        assert ws_msg["type"] == "reaction_added"
        assert ws_msg["reaction"]["emoji"] == "🔥"
        assert ws_msg["reaction"]["sender_name"] == "Sam"

    coach = client.post(
        "/api/coach/query",
        headers=headers,
        json={"quick_action": "audit_week"},
    )
    assert coach.status_code == 200
    assert coach.json()["mode"] == "deterministic"
    assert len(coach.json()["tool_calls"]) == 3

    rev = client.put(
        f"/api/reviews/{season['current_week_number']}",
        headers=headers,
        json={
            "friction_summary": "Afternoon meetings compressed writing blocks.",
            "adjustment_plan": "Lock 8:30 AM deep blocks.",
            "submit": True,
            "clear_orphan_blocks": True,
            "prepopulate_next_week": True,
        },
    )
    assert rev.status_code == 200
    assert rev.json()["is_submitted"] is True

    exp_json = client.get("/api/exports/json", headers=headers)
    assert exp_json.status_code == 200
    assert "time_blocks" in exp_json.json()

    exp_csv = client.get("/api/exports/csv", headers=headers)
    assert exp_csv.status_code == 200
    assert "block_id,title,category_type" in exp_csv.text


def test_recurring_series_tenant_isolation_webhooks_and_backups(client):
    h_a = _register_and_headers(client, email="usera@example.com")
    h_b = _register_and_headers(client, email="userb@example.com")

    monday = date.today() - timedelta(days=date.today().weekday())
    season_a = client.post(
        "/api/seasons",
        headers=h_a,
        json={"title": "User A Season", "start_date": monday.isoformat()},
    ).json()

    # Tenant isolation: User B cannot read User A's goals
    cross_read = client.get(f"/api/seasons/{season_a['id']}/goals", headers=h_b)
    assert cross_read.status_code == 404

    # Materialize recurring BlockSeries
    series = client.post(
        "/api/block-series",
        headers=h_a,
        json={
            "title": "Mon/Wed Writing Block",
            "days_of_week": [0, 2],
            "local_start_time": "09:00",
            "duration_mins": 60,
            "energy_level": "HIGH",
            "where_statement": "Quiet desk",
            "what_statement": "Draft 500 words",
            "materialize_for_week_start": monday.isoformat(),
        },
    )
    assert series.status_code == 201
    blocks = client.get("/api/time-blocks", headers=h_a).json()
    assert len(blocks) == 2

    # Idempotent re-materialization does not duplicate
    dup = client.post(
        f"/api/block-series/materialize?week_start_date={monday.isoformat()}",
        headers=h_a,
    )
    assert dup.status_code == 200
    assert len(dup.json()) == 0

    # Webhooks & HMAC signing
    wh = client.post(
        "/api/webhooks",
        headers=h_a,
        json={"name": "BI Hook", "url": "https://example.org/spark", "secret": "whsec_123"},
    )
    assert wh.status_code == 201
    assert wh.json()["has_secret"] is True
    assert sign_webhook_payload("whsec_123", b"{}").startswith("sha256=")

    # Rolling backup
    bak = client.post("/api/backups/run", headers=h_a)
    assert bak.status_code == 200
    assert "file" in bak.json()


def test_ics_feed_parser_and_aes_settings(client):
    headers = _register_and_headers(client, email="ics@example.com")
    upd = client.patch(
        "/api/integrations/settings",
        headers=headers,
        json={"llm_provider": "gemini", "llm_api_key": "AIza-secret-123"},
    )
    assert upd.status_code == 200
    assert upd.json()["has_llm_key"] is True
    assert "AIza-secret-123" not in upd.text

    ics_sample = (
        "BEGIN:VCALENDAR\r\n"
        "VERSION:2.0\r\n"
        "BEGIN:VEVENT\r\n"
        "UID:ext-meeting-1\r\n"
        "SUMMARY:Team Standup\r\n"
        "DTSTART:20261218T090000Z\r\n"
        "DTEND:20261218T093000Z\r\n"
        "END:VEVENT\r\n"
        "END:VCALENDAR\r\n"
    )
    parsed = parse_ics_events(ics_sample)
    assert len(parsed) == 1
    assert parsed[0]["title"] == "Team Standup"
