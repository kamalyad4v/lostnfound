from datetime import datetime, timezone
import hashlib
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.ai.agents.coordinator import run_coordinator_agent
from app.ai.pipeline import execute_pipeline_for_item
from app.audit import create_notification, write_audit_log
from app.db import get_db
from app.deps import get_admin_user
from app.models import AuditLog, Handover, Item, Match, User
from app.routers.matches import create_or_get_handover
from app.schemas import AdminDecisionRequest, AdminHandoverConfirmRequest
from app.serializers import sanitize_match_for_viewer

router = APIRouter(prefix="/api/admin", tags=["admin"])


@router.get("/queue")
def get_admin_queue(
    admin_user: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    matches = db.scalars(
        select(Match)
        .where(Match.state.in_(["needs_review", "verified", "handover", "verifying"]))
        .order_by(desc(Match.updated_at))
    ).all()
    logs = db.scalars(select(AuditLog).order_by(desc(AuditLog.ts)).limit(40)).all()
    return {
        "matches": [sanitize_match_for_viewer(m, admin_user, db) for m in matches],
        "audit_logs": [
            {
                "id": l.id,
                "entity": l.entity,
                "entity_id": l.entity_id,
                "actor": l.actor,
                "action": l.action,
                "before": l.before,
                "after": l.after,
                "reason": l.reason,
                "ts": l.ts,
            }
            for l in logs
        ],
    }


@router.post("/matches/{match_id}/decision")
async def admin_decide_match(
    match_id: str,
    payload: AdminDecisionRequest,
    admin_user: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    match = db.get(Match, match_id)
    if not match:
        raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "Match not found."}})

    prev = match.state
    if payload.decision == "approve":
        match.state = "verified"
        coord = await run_coordinator_agent(
            state="verified",
            item_title=match.found_item.title,
            location=match.found_item.location_node,
            value_tier=match.found_item.value_tier,
        )
        create_or_get_handover(db, match, coord.handover_instructions, coord.suggested_slots)
        for uid in filter(None, [match.claimant_id, match.lost_item.user_id if match.lost_item else None]):
            create_notification(
                db,
                uid,
                "admin_approved",
                "Security Desk approved your claim",
                f"Reason: {payload.reason}. Pick your handover slot now.",
                f"/matches/{match.id}",
            )
    else:
        match.state = "rejected"
        for uid in filter(None, [match.claimant_id, match.lost_item.user_id if match.lost_item else None]):
            create_notification(
                db,
                uid,
                "admin_rejected",
                "Claim rejected by Security Desk",
                f"Reason: {payload.reason}.",
                f"/matches/{match.id}",
            )

    match.decision_rationale = f"Admin ({admin_user.email}): {payload.reason}"
    write_audit_log(
        db,
        entity="match",
        entity_id=match.id,
        actor=admin_user.id,
        action=f"admin.{payload.decision}",
        before={"state": prev},
        after={"state": match.state},
        reason=payload.reason,
    )
    db.commit()
    return {"id": match.id, "state": match.state}


@router.post("/rematch")
async def trigger_rematch(
    admin_user: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Re-run continuous matching across all open/matched lost items."""
    lost_ids = list(
        db.scalars(select(Item.id).where(Item.type == "lost", Item.status.in_(["open", "matched"]))).all()
    )
    total_matches = 0
    for lid in lost_ids:
        res = await execute_pipeline_for_item(lid, emit_trace=False)
        total_matches += len(res)

    write_audit_log(
        db,
        entity="system",
        entity_id="rematch",
        actor=admin_user.id,
        action="admin.rematch",
        after={"items_rescanned": len(lost_ids), "matches_touched": total_matches},
    )
    db.commit()
    return {"items_rescanned": len(lost_ids), "matches_touched": total_matches}


@router.post("/handover/confirm")
def admin_confirm_handover(
    payload: AdminHandoverConfirmRequest,
    admin_user: User = Depends(get_admin_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    handover: Handover | None = None
    if payload.match_id:
        handover = db.scalar(select(Handover).where(Handover.match_id == payload.match_id))
    elif payload.qr_token:
        handover = db.scalar(select(Handover).where(Handover.qr_token == payload.qr_token.strip()))
    elif payload.otp:
        otp_hash = hashlib.sha256(payload.otp.strip().encode("utf-8")).hexdigest()
        handover = db.scalar(
            select(Handover).where(
                Handover.otp_hash == otp_hash,
                Handover.completed_at.is_(None),
            )
        )

    if not handover:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "HANDOVER_NOT_FOUND", "message": "No matching handover record found."}},
        )

    if payload.otp:
        otp_hash = hashlib.sha256(payload.otp.strip().encode("utf-8")).hexdigest()
        if otp_hash != handover.otp_hash:
            raise HTTPException(
                status_code=status.HTTP_400_BAD_REQUEST,
                detail={"error": {"code": "INVALID_OTP", "message": "6-digit OTP does not match."}},
            )
    elif not payload.qr_token:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "MISSING_PROOF", "message": "Provide QR token or 6-digit OTP."}},
        )

    match = db.get(Match, handover.match_id)
    if not match:
        raise HTTPException(status_code=404, detail={"error": {"code": "MATCH_NOT_FOUND", "message": "Match not found."}})

    handover.holder_confirmed = True
    handover.owner_confirmed = True
    handover.completed_at = datetime.now(timezone.utc)
    match.state = "closed"
    if match.lost_item:
        match.lost_item.status = "closed"
    match.found_item.status = "closed"

    for uid in filter(None, [match.claimant_id, match.lost_item.user_id if match.lost_item else None, match.found_item.user_id]):
        create_notification(
            db,
            uid,
            "handover_completed",
            "Handover confirmed at Security Desk!",
            f"Your item recovery case is now closed ({handover.qr_token}).",
            f"/matches/{match.id}",
        )

    write_audit_log(
        db,
        entity="handover",
        entity_id=handover.id,
        actor=admin_user.id,
        action="admin.handover_confirmed",
        after={"match_state": "closed", "qr_token": handover.qr_token},
    )
    db.commit()
    return {"ok": True, "match_id": match.id, "match_state": "closed"}
