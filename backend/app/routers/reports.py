from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from fastapi.responses import StreamingResponse
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.ai.gemini_client import gemini_client
from app.ai.trace import trace_bus
from app.db import get_db
from app.deps import get_optional_user
from app.models import Item, Match, User
from app.serializers import sanitize_match_for_viewer, serialize_item

router = APIRouter(prefix="/api/reports", tags=["reports"])


@router.get("/{report_id}")
def get_report(
    report_id: str,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    item = db.get(Item, report_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "REPORT_NOT_FOUND", "message": "Report not found."}},
        )

    matches_stmt = (
        select(Match)
        .where((Match.lost_item_id == item.id) | (Match.found_item_id == item.id))
        .order_by(desc(Match.final_score))
    )
    matches = list(db.scalars(matches_stmt).all())
    # Only expose match list to report owner, admin, or claimants involved
    is_privileged = bool(viewer and (viewer.id == item.user_id or viewer.role == "admin"))
    visible_matches = [
        sanitize_match_for_viewer(m, viewer, db)
        for m in matches
        if is_privileged or (viewer and m.claimant_id == viewer.id)
    ]

    return {
        "item": serialize_item(item, viewer, db),
        "matches": visible_matches,
        "trace": trace_bus.get_history(report_id),
        "completed": item.status != "processing" or trace_bus.is_completed(report_id),
        "mock_mode": gemini_client.last_used_mock,
    }


@router.get("/{report_id}/trace")
async def stream_report_trace(report_id: str, db: Session = Depends(get_db)) -> StreamingResponse:
    item = db.get(Item, report_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "REPORT_NOT_FOUND", "message": "Report not found."}},
        )
    return StreamingResponse(
        trace_bus.stream(report_id),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )
