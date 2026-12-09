import json
from pathlib import Path
from typing import Any

from fastapi import APIRouter, Depends
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.db import get_db
from app.models import Item, Match
from app.schemas import StatsOut

router = APIRouter(prefix="/api", tags=["stats_and_campus"])
settings = get_settings()

CAMPUS_PATH = Path(__file__).resolve().parent.parent / "campus.json"


def load_campus_data() -> dict[str, Any]:
    return json.loads(CAMPUS_PATH.read_text(encoding="utf-8"))


@router.get("/campus")
def get_campus() -> dict[str, Any]:
    return load_campus_data()


@router.get("/stats", response_model=StatsOut)
def get_stats(db: Session = Depends(get_db)) -> StatsOut:
    reported = db.scalar(select(func.count(Item.id))) or 0
    matched = (
        db.scalar(
            select(func.count(Match.id)).where(
                Match.state.in_(["candidate", "verifying", "verified", "needs_review", "handover", "closed"])
            )
        )
        or 0
    )
    recovered = (
        db.scalar(select(func.count(Match.id)).where(Match.state == "closed")) or 0
    )
    # Compute average minutes between item creation and match creation
    matches = db.scalars(select(Match)).all()
    diffs: list[float] = []
    for m in matches:
        target = m.lost_item or m.found_item
        if target and m.created_at and target.created_at:
            delta_min = max(0.2, abs((m.created_at - target.created_at).total_seconds()) / 60.0)
            diffs.append(min(delta_min, 120.0))
    avg_minutes = round(sum(diffs) / len(diffs), 1) if diffs else 1.4

    return StatsOut(
        reported=reported,
        matched=matched,
        recovered=recovered,
        avg_minutes_to_match=avg_minutes,
        mock_mode=settings.mock_mode,
    )
