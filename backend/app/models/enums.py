from __future__ import annotations

import enum


class GoalStatus(str, enum.Enum):
    ON_TRACK = "ON_TRACK"
    AT_RISK = "AT_RISK"
    OFF_TRACK = "OFF_TRACK"


class EnergyLevel(str, enum.Enum):
    HIGH = "HIGH"
    MEDIUM = "MEDIUM"
    LOW = "LOW"


class BlockState(str, enum.Enum):
    PLANNED = "PLANNED"
    COMPLETED = "COMPLETED"
    SKIPPED = "SKIPPED"


class SkipReason(str, enum.Enum):
    LOW_ENERGY = "LOW_ENERGY"
    OVERRUN = "OVERRUN"
    DISTRACTION = "DISTRACTION"
    EXTERNAL_INTERRUPTION = "EXTERNAL_INTERRUPTION"
    SCOPE_CREEP = "SCOPE_CREEP"
    OTHER = "OTHER"
