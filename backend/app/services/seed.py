from __future__ import annotations

import json
from datetime import date, datetime, time, timedelta, timezone
from typing import List

from sqlalchemy.orm import Session

from app.core.security import generate_share_token, hash_password
from app.models.enums import BlockState, EnergyLevel, GoalStatus, SkipReason
from app.models.goal import Goal, RoadblockPlan, SupportArea
from app.models.integrations import UserIntegrationSettings
from app.models.planning import BlockSeries, Task, TimeBlock
from app.models.season import BuddyReaction, Season, WeeklyReview
from app.models.user import User
from app.services.telemetry import compute_weekly_telemetry, safe_zoneinfo


DEFAULT_SUPPORT_AREAS = [
    (
        "Inbox",
        "Quick captures, one-off errands, or unsorted to-dos you haven't placed yet.",
        "#64748B",
        "inbox",
    ),
    (
        "Operational Admin",
        "Paying bills, replying to emails, renewing documents, or routine work maintenance.",
        "#475569",
        "briefcase",
    ),
    (
        "Personal Maintenance",
        "Grocery runs, house chores, laundry, or general appointments.",
        "#0F766E",
        "heart-pulse",
    ),
]


def ensure_default_support_areas(db: Session, user: User) -> List[SupportArea]:
    existing = db.query(SupportArea).filter(SupportArea.user_id == user.id).all()
    if existing:
        desc_by_name = {name: desc for name, desc, _, _ in DEFAULT_SUPPORT_AREAS}
        changed = False
        for area in existing:
            if not area.description and area.name in desc_by_name:
                area.description = desc_by_name[area.name]
                changed = True
        if changed:
            db.flush()
        return existing

    created: List[SupportArea] = []
    for name, description, color, icon in DEFAULT_SUPPORT_AREAS:
        area = SupportArea(
            user_id=user.id,
            name=name,
            description=description,
            color_hex=color,
            icon_slug=icon,
            is_default=True,
        )
        db.add(area)
        created.append(area)
    db.flush()
    return created


def ensure_integration_settings(db: Session, user: User) -> UserIntegrationSettings:
    settings = (
        db.query(UserIntegrationSettings)
        .filter(UserIntegrationSettings.user_id == user.id)
        .first()
    )
    if settings is None:
        settings = UserIntegrationSettings(user_id=user.id)
        db.add(settings)
        db.flush()
    return settings


def get_or_create_demo_user(db: Session, tz_name: str = "UTC") -> User:
    """Create (or return existing) realistic Week-4 demo user for immediate evaluation."""
    demo_email = "demo@sparkgoals.app"
    existing = db.query(User).filter(User.email == demo_email).first()
    if existing:
        return existing

    tz = safe_zoneinfo(tz_name)
    now_local = datetime.now(tz)
    monday_this_week = now_local.date() - timedelta(days=now_local.weekday())
    season_start = monday_this_week - timedelta(weeks=3)  # Currently Week 4 of 12
    season_end = season_start + timedelta(days=83)

    user = User(
        email=demo_email,
        password_hash=hash_password("SparkDemo123!"),
        full_name="Alex Mercer",
        timezone=tz.key,
        is_demo=True,
    )
    db.add(user)
    db.flush()

    areas = ensure_default_support_areas(db, user)
    ensure_integration_settings(db, user)
    admin_area = next((a for a in areas if a.name == "Operational Admin"), areas[0])
    inbox_area = next((a for a in areas if a.name == "Inbox"), areas[0])

    season = Season(
        user_id=user.id,
        title="Season 1 — Builder & Vitality Sprint",
        start_date=season_start,
        end_date=season_end,
        is_active=True,
        share_token=generate_share_token(),
        share_enabled=True,
    )
    db.add(season)
    db.flush()

    goals_spec = [
        {
            "title": "Ship SPARK Beta Release",
            "approach": "Complete 5 focused architecture & coding blocks weekly until core beta ships",
            "wish": "Launch a calm, evidence-based goal system that users love using every Sunday.",
            "outcome": "Confidently demo a fast, reliable beta with zero critical bugs.",
            "blocks": 5,
            "duration": 90,
            "color": "#2563EB",
            "icon": "rocket",
            "status": GoalStatus.ON_TRACK,
            "woop": (
                "Afternoon fatigue or context-switching into Slack messages",
                "Close Slack, do a 20-minute isolated unit test or single endpoint refactor",
                20,
                SkipReason.LOW_ENERGY,
            ),
            "tasks": [
                ("Finalize telemetry scoring engine", 90, EnergyLevel.HIGH),
                ("Wire Google Calendar sync delta handler", 60, EnergyLevel.HIGH),
                ("Polish Sunday Review step transitions", 60, EnergyLevel.MEDIUM),
            ],
        },
        {
            "title": "Half-Marathon Base Conditioning",
            "approach": "Run 3 structured Zone-2 & tempo sessions weekly to build aerobic durability",
            "wish": "Feel energized and strong running 15km pain-free by Week 12.",
            "outcome": "Steady resting heart rate, crisp mornings, and stronger focus all week.",
            "blocks": 3,
            "duration": 60,
            "color": "#059669",
            "icon": "flame",
            "status": GoalStatus.ON_TRACK,
            "woop": (
                "Rainy weather or heavy legs after a long workday",
                "Do a 15-minute indoor mobility + kettlebell warm-up flow in the living room",
                15,
                SkipReason.LOW_ENERGY,
            ),
            "tasks": [
                ("45m Zone-2 river loop run", 60, EnergyLevel.MEDIUM),
                ("Tempo intervals (6x400m) + stretch", 60, EnergyLevel.HIGH),
            ],
        },
        {
            "title": "Publish Technical Writing Series",
            "approach": "Draft and edit 3 deep-dive engineering essays per week before noon",
            "wish": "Publish clear, practical system design essays consistently.",
            "outcome": "A growing portfolio of 12 essays helping peers and attracting collaborators.",
            "blocks": 3,
            "duration": 60,
            "color": "#7C3AED",
            "icon": "pen-tool",
            "status": GoalStatus.AT_RISK,
            "woop": (
                "Blank-page perfectionism or getting pulled into morning meetings",
                "Write a rough 15-minute bulleted outline of 5 sentences with zero editing",
                15,
                SkipReason.DISTRACTION,
            ),
            "tasks": [
                ("Outline essay on local-first sync", 45, EnergyLevel.HIGH),
                ("Edit draft #4 & add architecture diagram", 60, EnergyLevel.MEDIUM),
            ],
        },
        {
            "title": "Conversational Spanish Fluency",
            "approach": "Practice 4 active listening and speaking drills weekly during midday breaks",
            "wish": "Hold fluid 15-minute everyday conversations with confidence.",
            "outcome": "Natural comprehension during travel and weekly tutor chats.",
            "blocks": 4,
            "duration": 30,
            "color": "#D97706",
            "icon": "sparkles",
            "status": GoalStatus.ON_TRACK,
            "woop": (
                "Meeting overrun eating into lunch break",
                "Listen to 15 minutes of Spanish podcast while making coffee",
                15,
                SkipReason.OVERRUN,
            ),
            "tasks": [
                ("30m iTalki speaking drill", 30, EnergyLevel.MEDIUM),
                ("Shadowing audio lesson 14", 30, EnergyLevel.LOW),
            ],
        },
    ]

    goals: List[Goal] = []
    roadblocks: dict[str, RoadblockPlan] = {}
    tasks_by_goal: dict = {}

    for idx, spec in enumerate(goals_spec):
        g = Goal(
            season_id=season.id,
            title=spec["title"],
            approach_statement=spec["approach"],
            wish_statement=spec["wish"],
            outcome_vision=spec["outcome"],
            target_weekly_blocks=spec["blocks"],
            default_block_duration_mins=spec["duration"],
            finish_line_date=season_end,
            color_hex=spec["color"],
            icon_slug=spec["icon"],
            status=spec["status"],
            sort_order=idx,
        )
        db.add(g)
        db.flush()
        goals.append(g)

        obs, act, dur, cat = spec["woop"]
        rb = RoadblockPlan(
            goal_id=g.id,
            obstacle_trigger=obs,
            fallback_action=act,
            fallback_duration_mins=dur,
            trigger_category=cat,
        )
        db.add(rb)
        db.flush()
        roadblocks[str(g.id)] = rb

        g_tasks: List[Task] = []
        for t_title, t_mins, t_energy in spec["tasks"]:
            t = Task(
                user_id=user.id,
                goal_id=g.id,
                title=t_title,
                estimated_minutes=t_mins,
                energy_level=t_energy,
            )
            db.add(t)
            g_tasks.append(t)
        db.flush()
        tasks_by_goal[str(g.id)] = g_tasks

    # Support area tasks (excluded from goal metrics)
    db.add(
        Task(
            user_id=user.id,
            support_area_id=admin_area.id,
            title="Clear weekly invoices & expense receipts",
            estimated_minutes=30,
            energy_level=EnergyLevel.LOW,
        )
    )
    db.add(
        Task(
            user_id=user.id,
            support_area_id=inbox_area.id,
            title="Triage GitHub notifications & PR reviews",
            estimated_minutes=30,
            energy_level=EnergyLevel.LOW,
        )
    )

    # Recurring series for Ship SPARK Beta
    series = BlockSeries(
        user_id=user.id,
        goal_id=goals[0].id,
        title="Morning Deep Work — SPARK Architecture",
        days_of_week=json.dumps([0, 2, 4]),
        local_start_time="08:30",
        duration_mins=90,
        energy_level=EnergyLevel.HIGH,
        where_statement="Home desk, phone in hallway, noise-canceling headphones",
        what_statement="Open codebase and complete one prioritized milestone before Slack",
    )
    db.add(series)
    db.flush()

    def add_block(
        day_date: date,
        hour: int,
        minute: int,
        duration_mins: int,
        title: str,
        goal: Goal | None = None,
        support: SupportArea | None = None,
        energy: EnergyLevel = EnergyLevel.HIGH,
        state: BlockState = BlockState.PLANNED,
        is_fallback: bool = False,
        rb: RoadblockPlan | None = None,
        skip_reason: SkipReason | None = None,
        where_stmt: str = "Focused desk, notifications paused",
        what_stmt: str = "Start with the smallest concrete sub-step",
        linked_series: BlockSeries | None = None,
    ):
        local_s = datetime.combine(day_date, time(hour, minute), tzinfo=tz)
        local_e = local_s + timedelta(minutes=duration_mins)
        db.add(
            TimeBlock(
                user_id=user.id,
                goal_id=goal.id if goal else None,
                support_area_id=support.id if support else None,
                series_id=linked_series.id if linked_series else None,
                title=title,
                start_time=local_s.astimezone(timezone.utc),
                end_time=local_e.astimezone(timezone.utc),
                energy_level=energy,
                state=state,
                is_fallback=is_fallback,
                fallback_roadblock_id=rb.id if rb else None,
                original_duration_mins=60 if is_fallback else None,
                skip_reason=skip_reason,
                where_statement=where_stmt,
                what_statement=what_stmt,
            )
        )

    # Populate Weeks 1-3 historical blocks + current Week 4 blocks
    for w_offset in range(3):
        wk_mon = season_start + timedelta(weeks=w_offset)
        add_block(wk_mon, 8, 30, 90, "SPARK Core Sprint", goals[0], energy=EnergyLevel.HIGH, state=BlockState.COMPLETED, linked_series=series)
        add_block(wk_mon + timedelta(days=1), 7, 0, 60, "Zone-2 Conditioning Run", goals[1], energy=EnergyLevel.MEDIUM, state=BlockState.COMPLETED)
        add_block(wk_mon + timedelta(days=2), 8, 30, 90, "SPARK API & Tests", goals[0], energy=EnergyLevel.HIGH, state=BlockState.COMPLETED, linked_series=series)
        add_block(wk_mon + timedelta(days=3), 10, 0, 15, "Essay Outline (WOOP Fallback)", goals[2], energy=EnergyLevel.LOW, state=BlockState.COMPLETED, is_fallback=True, rb=roadblocks[str(goals[2].id)])
        add_block(wk_mon + timedelta(days=4), 8, 30, 90, "SPARK UI Polish", goals[0], energy=EnergyLevel.HIGH, state=BlockState.SKIPPED if w_offset == 1 else BlockState.COMPLETED, skip_reason=SkipReason.OVERRUN if w_offset == 1 else None, linked_series=series)
        add_block(wk_mon + timedelta(days=5), 9, 0, 60, "Long Aerobic Run", goals[1], energy=EnergyLevel.MEDIUM, state=BlockState.COMPLETED)

    # Current week (Week 4) rich calendar around today
    add_block(monday_this_week, 8, 30, 90, "Morning Deep Work — SPARK Architecture", goals[0], energy=EnergyLevel.HIGH, state=BlockState.COMPLETED, linked_series=series)
    add_block(monday_this_week, 12, 30, 30, "Spanish Speaking Drill", goals[3], energy=EnergyLevel.MEDIUM, state=BlockState.COMPLETED, where_stmt="Kitchen table with notebook", what_stmt="Review 10 verb flashcards and record 3m voice memo")
    add_block(monday_this_week, 16, 0, 30, "Weekly Admin & Invoices", support=admin_area, energy=EnergyLevel.LOW, state=BlockState.COMPLETED)

    add_block(monday_this_week + timedelta(days=1), 7, 0, 60, "Zone-2 River Loop Run", goals[1], energy=EnergyLevel.MEDIUM, state=BlockState.COMPLETED, where_stmt="River trailhead", what_stmt="Lace up shoes and jog first 5 mins slow")
    add_block(monday_this_week + timedelta(days=1), 10, 0, 15, "Outline Essay (WOOP Fallback)", goals[2], energy=EnergyLevel.LOW, state=BlockState.COMPLETED, is_fallback=True, rb=roadblocks[str(goals[2].id)], where_stmt="Coffee shop offline mode", what_stmt="Write 5 rough bullet points")
    add_block(monday_this_week + timedelta(days=1), 14, 0, 60, "Draft Essay Intro", goals[2], energy=EnergyLevel.HIGH, state=BlockState.SKIPPED, skip_reason=SkipReason.DISTRACTION)

    add_block(monday_this_week + timedelta(days=2), 8, 30, 90, "Morning Deep Work — Telemetry Engine", goals[0], energy=EnergyLevel.HIGH, state=BlockState.COMPLETED, linked_series=series)
    add_block(monday_this_week + timedelta(days=2), 13, 0, 30, "Spanish Podcast Shadowing", goals[3], energy=EnergyLevel.LOW, state=BlockState.COMPLETED)

    add_block(monday_this_week + timedelta(days=3), 9, 0, 60, "Tempo Intervals + Mobility", goals[1], energy=EnergyLevel.HIGH, state=BlockState.COMPLETED)
    add_block(monday_this_week + timedelta(days=3), 15, 0, 45, "Inbox & PR Triage", support=inbox_area, energy=EnergyLevel.LOW, state=BlockState.PLANNED)

    add_block(monday_this_week + timedelta(days=4), 8, 30, 90, "Morning Deep Work — Calendar Grid", goals[0], energy=EnergyLevel.HIGH, state=BlockState.PLANNED, linked_series=series)
    add_block(monday_this_week + timedelta(days=4), 11, 0, 60, "Edit Technical Essay #4", goals[2], energy=EnergyLevel.MEDIUM, state=BlockState.PLANNED)
    add_block(monday_this_week + timedelta(days=5), 9, 30, 60, "Weekend Long Trail Run", goals[1], energy=EnergyLevel.MEDIUM, state=BlockState.PLANNED)
    add_block(monday_this_week + timedelta(days=6), 17, 0, 30, "Sunday SPARK Review & Cleanse", support=admin_area, energy=EnergyLevel.LOW, state=BlockState.PLANNED)

    db.flush()

    # Historical WeeklyReviews for Weeks 1-3
    for wk in range(1, 4):
        telemetry = compute_weekly_telemetry(db, user, season, week_number=wk)
        review = WeeklyReview(
            season_id=season.id,
            week_number=wk,
            week_start_date=telemetry.week_start_date,
            week_end_date=telemetry.week_end_date,
            consistency_score=telemetry.consistency_score,
            planned_blocks_count=telemetry.planned_blocks,
            completed_blocks_count=telemetry.completed_blocks,
            fallback_completed_count=telemetry.fallback_completed_blocks,
            skipped_blocks_count=telemetry.skipped_blocks,
            goal_health_snapshot=json.dumps([g.model_dump(mode="json") for g in telemetry.goals]),
            friction_summary="Afternoon meetings drifted into deep work slots on Thursday." if wk == 2 else "Smooth execution with 1 WOOP fallback keeping momentum alive.",
            adjustment_plan="Protect 8:30 AM deep blocks and shrink Tuesday writing target to 45 mins.",
            is_submitted=True,
            submitted_at=datetime.now(timezone.utc) - timedelta(weeks=4 - wk),
            share_token=generate_share_token() if wk == 3 else None,
            share_enabled=(wk == 3),
        )
        db.add(review)

    db.add(
        BuddyReaction(
            season_id=season.id,
            goal_id=goals[0].id,
            emoji="🔥",
            sender_name="Maya (Accountability Partner)",
            message="Love how consistent your morning deep blocks have been in Week 4!",
        )
    )
    db.commit()
    return user
