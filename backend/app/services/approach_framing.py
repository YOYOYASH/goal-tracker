from __future__ import annotations

import re
from typing import List

from app.schemas.season import ApproachFramingResponse

AVOIDANCE_PATTERNS = [
    (r"\bquit\b", "quit"),
    (r"\bstop\b", "stop"),
    (r"\bavoid\b", "avoid"),
    (r"\bdon['’]?t\b", "don't"),
    (r"\bnever\b", "never"),
    (r"\bcut\s+(?:out|down)\b", "cut out"),
    (r"\bgive\s+up\b", "give up"),
    (r"\bno\s+more\b", "no more"),
    (r"\beliminate\b", "eliminate"),
    (r"\bprocrastinat(?:e|ing)\b", "procrastinate"),
    (r"\bwast(?:e|ing)\b", "waste"),
]


def evaluate_approach_framing_deterministic(text: str) -> ApproachFramingResponse:
    """Evaluate a goal statement for avoidance terms and suggest positive approach rewrites."""
    normalized = text.strip()
    lowered = normalized.lower()
    matched: List[str] = []

    for pattern, label in AVOIDANCE_PATTERNS:
        if re.search(pattern, lowered):
            if label not in matched:
                matched.append(label)

    if not matched:
        return ApproachFramingResponse(
            is_avoidance=False,
            matched_terms=[],
            suggestions=[],
            rationale="Your statement already uses positive, approach-oriented framing focused on what you will actively build or practice.",
            source="deterministic",
        )

    suggestions: List[str] = []

    if any(k in lowered for k in ("junk", "sugar", "snack", "fast food", "eat")):
        suggestions.append("Fuel my body with nutritious home-cooked meals on 5 days each week")
        suggestions.append("Prep energizing whole-food lunches every Sunday and Wednesday")
    elif any(k in lowered for k in ("scroll", "phone", "social media", "youtube", "tiktok", "netflix", "screen")):
        suggestions.append("Protect 90-minute phone-free deep focus mornings before checking feeds")
        suggestions.append("Replace evening screen drift with 30 minutes of deliberate reading or rest")
    elif any(k in lowered for k in ("procrastinat", "delay", "put off", "distract")):
        suggestions.append("Launch my first 25-minute deep work sprint within 10 minutes of sitting down")
        suggestions.append("Ship one measurable daily milestone before opening chat or email")
    elif any(k in lowered for k in ("sleep", "late", "tired", "stay up")):
        suggestions.append("Start a calm 10:30 PM wind-down routine for 7.5+ hours of restorative sleep")
    else:
        cleaned = normalized
        for pattern, _ in AVOIDANCE_PATTERNS:
            cleaned = re.sub(pattern, "", cleaned, flags=re.IGNORECASE).strip(" ,.-")
        subject = cleaned if cleaned else "my key priority"
        suggestions.append(f"Actively dedicate focused weekly sessions toward building {subject}")
        suggestions.append(f"Complete 4 intentional, measurable milestones advancing {subject} each week")
        suggestions.append(f"Replace old friction around {subject} with a clear 15-minute daily starter ritual")

    return ApproachFramingResponse(
        is_avoidance=True,
        matched_terms=matched,
        suggestions=suggestions[:3],
        rationale=(
            f"Avoidance goals ({', '.join(matched)}) trigger threat monitoring and willpower fatigue. "
            "Reframing toward an observable positive action improves follow-through."
        ),
        source="deterministic",
    )
