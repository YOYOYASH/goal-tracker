from __future__ import annotations

import json
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Dict, Any, List

from app.core.config import get_settings
from app.db.session import SessionLocal
from app.models.goal import Goal, RoadblockPlan, SupportArea
from app.models.planning import BlockSeries, Task, TimeBlock
from app.models.season import Season, WeeklyReview
from app.models.user import User


def run_rolling_backup() -> Dict[str, Any]:
    """Execute an atomic SQLite hot backup (or JSON snapshot for PostgreSQL) and prune old copies."""
    settings = get_settings()
    backup_dir = Path(settings.backup_dir)
    backup_dir.mkdir(parents=True, exist_ok=True)
    stamp = datetime.now(timezone.utc).strftime("%Y%m%d_%H%M%S")

    if settings.database_url.startswith("sqlite:///"):
        raw_path = settings.database_url[len("sqlite:///"):]
        if raw_path != ":memory:" and Path(raw_path).exists():
            dest_file = backup_dir / f"spark_backup_{stamp}.db"
            src = sqlite3.connect(raw_path)
            dst = sqlite3.connect(str(dest_file))
            try:
                src.backup(dst)
            finally:
                dst.close()
                src.close()
            _prune_backups(backup_dir, "spark_backup_*.db", settings.backup_retention_count)
            return {"mode": "sqlite", "file": str(dest_file), "timestamp": stamp}

    # PostgreSQL or in-memory fallback: export structured JSON snapshot
    dest_file = backup_dir / f"spark_snapshot_{stamp}.json"
    db = SessionLocal()
    try:
        snapshot = {
            "timestamp": stamp,
            "users": db.query(User).count(),
            "seasons": db.query(Season).count(),
            "goals": db.query(Goal).count(),
            "roadblock_plans": db.query(RoadblockPlan).count(),
            "support_areas": db.query(SupportArea).count(),
            "tasks": db.query(Task).count(),
            "block_series": db.query(BlockSeries).count(),
            "time_blocks": db.query(TimeBlock).count(),
            "weekly_reviews": db.query(WeeklyReview).count(),
        }
        dest_file.write_text(json.dumps(snapshot, indent=2), encoding="utf-8")
    finally:
        db.close()

    _prune_backups(backup_dir, "spark_snapshot_*.json", settings.backup_retention_count)
    return {"mode": "snapshot", "file": str(dest_file), "timestamp": stamp}


def _prune_backups(backup_dir: Path, pattern: str, keep: int) -> None:
    files: List[Path] = sorted(backup_dir.glob(pattern), key=lambda p: p.stat().st_mtime, reverse=True)
    for old in files[keep:]:
        try:
            old.unlink()
        except OSError:
            pass
