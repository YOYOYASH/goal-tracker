from __future__ import annotations

import json
from typing import Any, Dict, List, Optional, Tuple

import httpx
from sqlalchemy.orm import Session, selectinload

from app.core.config import get_settings
from app.core.security import decrypt_secret
from app.models.goal import Goal
from app.models.integrations import UserIntegrationSettings
from app.models.season import Season
from app.models.user import User
from app.schemas.analytics import TelemetrySummaryOut
from app.schemas.integrations import AICoachResponse, AICoachToolCallOut
from app.services.telemetry import compute_weekly_telemetry


def _run_readonly_tools(
    db: Session,
    user: User,
    season: Season,
    week_number: Optional[int],
) -> Tuple[TelemetrySummaryOut, List[AICoachToolCallOut]]:
    """Run strictly read-only telemetry audit tools (zero calendar mutation tools)."""
    telemetry = compute_weekly_telemetry(db, user, season, week_number=week_number)
    goals = (
        db.query(Goal)
        .options(selectinload(Goal.roadblock_plans))
        .filter(Goal.season_id == season.id, Goal.is_archived.is_(False))
        .all()
    )

    tool_calls = [
        AICoachToolCallOut(
            tool_name="get_weekly_telemetry",
            summary=(
                f"Week {telemetry.week_number}: {telemetry.consistency_score}% consistency "
                f"({telemetry.completed_blocks} completed + {telemetry.fallback_completed_blocks} fallback "
                f"/ {telemetry.actioned_or_elapsed_blocks} elapsed/actioned blocks)."
            ),
            data={
                "week_number": telemetry.week_number,
                "consistency_score": telemetry.consistency_score,
                "target_consistency": telemetry.target_consistency,
                "planned_blocks": telemetry.planned_blocks,
                "completed_blocks": telemetry.completed_blocks,
                "fallback_completed_blocks": telemetry.fallback_completed_blocks,
                "skipped_blocks": telemetry.skipped_blocks,
                "fallback_activation_rate": telemetry.fallback_activation_rate,
                "support_area_hours": telemetry.support_area_hours,
            },
        ),
        AICoachToolCallOut(
            tool_name="get_goal_allocation_audit",
            summary=f"Audited {len(telemetry.goals)} active goals against weekly deep work hour targets.",
            data={
                "goals": [
                    {
                        "title": g.goal_title,
                        "status": g.status.value,
                        "health_badge": g.health_badge.value,
                        "target_hours": g.target_weekly_hours,
                        "planned_hours": g.planned_hours,
                        "completed_hours": round(g.completed_hours + g.fallback_completed_hours, 2),
                        "roadblocks_configured": len(
                            next((x.roadblock_plans for x in goals if x.id == g.goal_id), [])
                        ),
                    }
                    for g in telemetry.goals
                ]
            },
        ),
        AICoachToolCallOut(
            tool_name="get_skip_and_energy_diagnostics",
            summary=(
                f"Analyzed {telemetry.skipped_blocks} skipped blocks and "
                f"{len(telemetry.energy_distribution)} energy tiers."
            ),
            data={
                "skip_breakdown": [s.model_dump(mode="json") for s in telemetry.skip_breakdown],
                "energy_distribution": [
                    e.model_dump(mode="json") for e in telemetry.energy_distribution
                ],
            },
        ),
    ]
    return telemetry, tool_calls


def _deterministic_coach_reply(
    telemetry: TelemetrySummaryOut,
    quick_action: Optional[str],
    prompt: Optional[str],
) -> str:
    total_goal_done_hrs = round(
        sum(g.completed_hours + g.fallback_completed_hours for g in telemetry.goals), 1
    )
    total_goal_target_hrs = round(sum(g.target_weekly_hours for g in telemetry.goals), 1)
    at_risk = [g for g in telemetry.goals if g.health_badge.value != "ON_TRACK"]
    top_skip = telemetry.skip_breakdown[0] if telemetry.skip_breakdown else None

    if quick_action == "where_time_went":
        lines = [
            f"Week {telemetry.week_number} Time Allocation Breakdown:",
            f"- Strategic Goal Execution: {total_goal_done_hrs}h logged vs. {total_goal_target_hrs}h target.",
            f"- Support Areas (Admin/Inbox): {telemetry.support_area_hours}h (isolated from Consistency Score).",
        ]
        for g in telemetry.goals:
            done_h = round(g.completed_hours + g.fallback_completed_hours, 1)
            lines.append(
                f"  * {g.goal_title}: {done_h}h completed / {g.planned_hours}h planned (target {g.target_weekly_hours}h)"
            )
        return "\n".join(lines)

    if quick_action == "off_track_goals":
        if not at_risk:
            return (
                f"All {len(telemetry.goals)} season goals are currently On Track for Week {telemetry.week_number} "
                f"with {telemetry.consistency_score}% consistency. Keep protecting your high-energy morning blocks."
            )
        lines = [f"Goals needing attention in Week {telemetry.week_number}:"]
        for g in at_risk:
            done_h = round(g.completed_hours + g.fallback_completed_hours, 1)
            gap = max(0.0, round(g.target_weekly_hours - done_h, 1))
            lines.append(
                f"- {g.goal_title} ({g.health_badge.value}): {done_h}h completed vs {g.target_weekly_hours}h target "
                f"(remaining gap: {gap}h). Consider pairing with a 15m WOOP starter block on your next open slot."
            )
        return "\n".join(lines)

    if quick_action == "friction_diagnostic":
        if telemetry.skipped_blocks == 0:
            return (
                f"Zero skipped blocks in Week {telemetry.week_number}! "
                f"Fallback activations: {telemetry.fallback_completed_blocks}."
            )
        reason_label = top_skip.reason.value.replace("_", " ").title() if top_skip else "Mixed"
        return (
            f"Friction Diagnostic (Week {telemetry.week_number}): {telemetry.skipped_blocks} skipped block(s), "
            f"with '{reason_label}' accounting for {top_skip.percentage if top_skip else 0}%. "
            f"Your WOOP fallback activation rate is {telemetry.fallback_activation_rate}%. "
            "Recommendation: schedule high-energy blocks earlier in the day and lower the initial friction threshold."
        )

    # Default / audit_week / custom prompt
    status_phrase = (
        "above your 80% sustainable target"
        if telemetry.consistency_score >= 80
        else "below the 80% sustainable baseline"
    )
    summary = (
        f"Week {telemetry.week_number} Audit: Consistency Score is {telemetry.consistency_score}% ({status_phrase}). "
        f"You've completed {telemetry.completed_blocks} full blocks and {telemetry.fallback_completed_blocks} WOOP fallback blocks "
        f"({total_goal_done_hrs}h strategic deep work vs {total_goal_target_hrs}h target; {telemetry.support_area_hours}h on Support Areas)."
    )
    if at_risk:
        names = ", ".join(g.goal_title for g in at_risk)
        summary += f" Off-track/at-risk goals to prioritize next: {names}."
    if top_skip:
        summary += (
            f" Primary friction cause: {top_skip.reason.value.replace('_', ' ').title()} "
            f"({top_skip.count} skip(s))."
        )
    if prompt:
        summary += " (Add an LLM API key in Settings anytime for deeper natural-language synthesis; calendar stays read-only.)"
    return summary


def _resolve_llm_config(
    settings_row: UserIntegrationSettings | None,
) -> Optional[Tuple[str, str, Optional[str], Optional[str]]]:
    if settings_row and settings_row.llm_api_key_encrypted and settings_row.llm_provider:
        key = decrypt_secret(settings_row.llm_api_key_encrypted)
        if key:
            return (
                settings_row.llm_provider,
                key,
                settings_row.llm_model,
                settings_row.llm_base_url,
            )

    cfg = get_settings()
    if cfg.default_llm_provider and cfg.default_llm_api_key:
        return (
            cfg.default_llm_provider,
            cfg.default_llm_api_key,
            cfg.default_llm_model,
            cfg.default_llm_base_url,
        )
    return None


async def _call_llm(
    provider: str,
    api_key: str,
    model: Optional[str],
    base_url: Optional[str],
    system_prompt: str,
    user_prompt: str,
) -> str:
    async with httpx.AsyncClient(timeout=20.0) as client:
        if provider in ("openai", "openai_compatible"):
            endpoint = (base_url or "https://api.openai.com/v1").rstrip("/") + "/chat/completions"
            resp = await client.post(
                endpoint,
                headers={"Authorization": f"Bearer {api_key}", "Content-Type": "application/json"},
                json={
                    "model": model or "gpt-4o-mini",
                    "messages": [
                        {"role": "system", "content": system_prompt},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.3,
                },
            )
            resp.raise_for_status()
            return resp.json()["choices"][0]["message"]["content"].strip()

        if provider == "anthropic":
            resp = await client.post(
                "https://api.anthropic.com/v1/messages",
                headers={
                    "x-api-key": api_key,
                    "anthropic-version": "2023-06-01",
                    "content-type": "application/json",
                },
                json={
                    "model": model or "claude-3-5-haiku-latest",
                    "max_tokens": 500,
                    "system": system_prompt,
                    "messages": [{"role": "user", "content": user_prompt}],
                },
            )
            resp.raise_for_status()
            return resp.json()["content"][0]["text"].strip()

        if provider == "gemini":
            chosen_model = model or "gemini-2.0-flash"
            endpoint = (
                f"https://generativelanguage.googleapis.com/v1beta/models/{chosen_model}:generateContent"
            )
            resp = await client.post(
                endpoint,
                params={"key": api_key},
                json={
                    "system_instruction": {"parts": [{"text": system_prompt}]},
                    "contents": [{"parts": [{"text": user_prompt}]}],
                },
            )
            resp.raise_for_status()
            return resp.json()["candidates"][0]["content"]["parts"][0]["text"].strip()

    raise ValueError(f"Unsupported LLM provider: {provider}")


async def query_ai_coach(
    db: Session,
    user: User,
    season: Season,
    prompt: Optional[str],
    quick_action: Optional[str],
    week_number: Optional[int],
    settings_row: UserIntegrationSettings | None,
) -> AICoachResponse:
    """Execute read-only telemetry tools and synthesize an actionable coaching response."""
    telemetry, tool_calls = _run_readonly_tools(db, user, season, week_number)
    llm_cfg = _resolve_llm_config(settings_row)

    action_prompt = prompt or {
        "audit_week": "Audit my week: compare planned vs completed deep work hours and consistency score.",
        "where_time_went": "Where did my time go this week across goals, support areas, and energy levels?",
        "off_track_goals": "Identify off-track or at-risk goals and suggest WOOP/scheduling adjustments I can make myself.",
        "friction_diagnostic": "Summarize my skip root causes and WOOP fallback activation performance.",
    }.get(quick_action or "audit_week", "Audit my week.")

    if llm_cfg:
        provider, api_key, model, base_url = llm_cfg
        system_prompt = (
            "You are the SPARK Read-Only AI Coach. You analyze time-blocking telemetry, "
            "12-week Season goals (80% consistency target), energy alignment, and WOOP roadblocks. "
            "You ONLY have read-only telemetry tools—never claim to modify or write to the user's calendar. "
            "Be concise, practical, encouraging, and cite exact numbers from the tool outputs."
        )
        context_blob = json.dumps([tc.model_dump(mode="json") for tc in tool_calls], indent=2)
        user_msg = f"User question: {action_prompt}\n\nRead-only telemetry tool outputs:\n{context_blob}"
        try:
            answer = await _call_llm(provider, api_key, model, base_url, system_prompt, user_msg)
            return AICoachResponse(answer=answer, mode="llm", tool_calls=tool_calls)
        except Exception:
            # Graceful fallback if provider rate-limits or network fails
            pass

    fallback_answer = _deterministic_coach_reply(telemetry, quick_action, prompt)
    return AICoachResponse(answer=fallback_answer, mode="deterministic", tool_calls=tool_calls)


async def suggest_approach_framing_with_llm(
    text: str,
    settings_row: UserIntegrationSettings | None,
) -> Optional[List[str]]:
    llm_cfg = _resolve_llm_config(settings_row)
    if not llm_cfg:
        return None
    provider, api_key, model, base_url = llm_cfg
    sys_p = (
        "Convert avoidance-framed goals into 3 positive, observable approach-oriented goal statements "
        "(what the user will actively do weekly). Return ONLY a JSON array of 3 strings."
    )
    try:
        raw = await _call_llm(provider, api_key, model, base_url, sys_p, f"Goal input: {text}")
        start = raw.find("[")
        end = raw.rfind("]")
        if start != -1 and end != -1:
            parsed = json.loads(raw[start : end + 1])
            if isinstance(parsed, list):
                return [str(x) for x in parsed[:3]]
    except Exception:
        return None
    return None
