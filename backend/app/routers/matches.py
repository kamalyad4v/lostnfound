from datetime import datetime, timezone
import hashlib
import secrets
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.agents.coordinator import run_coordinator_agent
from app.ai.engine.fusion import fuse_signals
from app.ai.engine.signals import are_categories_compatible, compute_all_signals
from app.ai.pipeline import _item_to_signal_dict
from app.audit import create_notification, write_audit_log
from app.db import get_db
from app.deps import get_current_user, get_optional_user
from app.models import Handover, Item, Match, User, Verification
from app.schemas import ChooseSlotRequest, HandoverOut
from app.serializers import sanitize_match_for_viewer

router = APIRouter(prefix="/api/matches", tags=["matches"])


def _can_view_match(match: Match, viewer: User | None) -> bool:
    if not viewer:
        return False
    if viewer.role == "admin":
        return True
    if match.claimant_id == viewer.id:
        return True
    if match.lost_item and match.lost_item.user_id == viewer.id:
        return True
    if match.found_item and match.found_item.user_id == viewer.id:
        return True
    return False


def _is_claimant_or_owner(match: Match, viewer: User) -> bool:
    if viewer.role == "admin":
        return True
    if match.claimant_id == viewer.id:
        return True
    if match.lost_item and match.lost_item.user_id == viewer.id:
        return True
    return False


def create_or_get_handover(db: Session, match: Match, instructions: str = "", slots: list[str] | None = None) -> Handover:
    existing = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if existing:
        return existing
    otp = f"{secrets.randbelow(900000) + 100000}"
    qr_token = f"REUNITE-{secrets.token_hex(6).upper()}"
    otp_hash = hashlib.sha256(otp.encode("utf-8")).hexdigest()
    location = "Security Desk (Main Gate)"
    if match.found_item and match.found_item.value_tier == "low" and match.found_item.item_holder == "finder":
        location = f"Security Desk or {match.found_item.location_node} Helpdesk"

    handover = Handover(
        match_id=match.id,
        location=location,
        slot_options=slots or [
            "Today, 4:00 PM – 5:00 PM",
            "Tomorrow, 10:30 AM – 11:30 AM",
            "Tomorrow, 2:00 PM – 3:00 PM",
        ],
        qr_token=qr_token,
        otp_hash=otp_hash,
        otp_code=otp,
        instructions=instructions
        or "Present your student/staff ID card, QR code, and 6-digit OTP at the pickup location.",
    )
    db.add(handover)
    db.flush()
    return handover


@router.get("/{match_id}")
def get_match(
    match_id: str,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    match = db.get(Match, match_id)
    if not match:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "MATCH_NOT_FOUND", "message": "Match not found."}},
        )
    if not _can_view_match(match, viewer):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Please log in as an involved party to view this match."}},
        )
    data = sanitize_match_for_viewer(match, viewer, db)
    verif = db.scalar(select(Verification).where(Verification.match_id == match.id))
    if verif:
        data["verification"] = {
            "id": verif.id,
            "result": verif.result,
            "trust_score": verif.trust_score,
            "attempts_left": verif.attempts,
            "locked_until": verif.locked_until,
        }
    handover = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if handover:
        show_otp = viewer is not None and _is_claimant_or_owner(match, viewer)
        data["handover"] = {
            "id": handover.id,
            "location": handover.location,
            "slot_options": handover.slot_options,
            "chosen_slot": handover.chosen_slot,
            "qr_token": handover.qr_token,
            "otp_code": handover.otp_code if show_otp else None,
            "instructions": handover.instructions,
            "holder_confirmed": handover.holder_confirmed,
            "owner_confirmed": handover.owner_confirmed,
            "completed_at": handover.completed_at,
        }
    is_claimant = bool(
        viewer
        and (
            match.claimant_id == viewer.id
            or (match.lost_item and match.lost_item.user_id == viewer.id)
        )
    )
    data["viewer_role_in_match"] = (
        "admin"
        if viewer and viewer.role == "admin"
        else ("claimant" if is_claimant else "finder")
    )
    return data


@router.post("/{target_id}/claim")
async def claim_found_item(
    target_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    """Flow D: 'This looks like mine' from a found item page."""
    found_item = db.get(Item, target_id)
    if not found_item or found_item.type != "found":
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "FOUND_ITEM_NOT_FOUND", "message": "Found item not found."}},
        )
    if found_item.user_id == current_user.id:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "OWN_ITEM", "message": "You cannot claim an item you reported as found."}},
        )

    # Check if claimant already has an active claim/match on this found item
    existing_claim = db.scalar(
        select(Match).where(
            Match.found_item_id == found_item.id,
            Match.claimant_id == current_user.id,
        )
    )
    if existing_claim:
        return {"match_id": existing_claim.id}

    # Check if claimant has an open/matched lost report with compatible category
    user_lost_items = db.scalars(
        select(Item).where(
            Item.user_id == current_user.id,
            Item.type == "lost",
            Item.status.in_(["open", "matched"]),
        )
    ).all()
    matching_lost = next(
        (li for li in user_lost_items if are_categories_compatible(li.category, found_item.category)),
        None,
    )

    if matching_lost:
        existing_pair = db.scalar(
            select(Match).where(
                Match.lost_item_id == matching_lost.id,
                Match.found_item_id == found_item.id,
            )
        )
        if existing_pair:
            existing_pair.claimant_id = current_user.id
            db.commit()
            return {"match_id": existing_pair.id}

        sigs, flags = compute_all_signals(_item_to_signal_dict(matching_lost), _item_to_signal_dict(found_item))
        fused = fuse_signals(sigs, **flags)
        match_obj = Match(
            lost_item_id=matching_lost.id,
            found_item_id=found_item.id,
            claimant_id=current_user.id,
            final_score=fused["final_score"],
            confidence=fused["confidence"],
            tier=fused["tier"],
            state="verifying",
            signal_vector=sigs,
            explanation="Manual claim linked to your existing lost report; ready for ownership verification.",
            decision_rationale="Claimant initiated verification from Found listing.",
            config_version=fused["config_version"],
        )
    else:
        match_obj = Match(
            lost_item_id=None,
            found_item_id=found_item.id,
            claimant_id=current_user.id,
            final_score=None,
            confidence=None,
            tier="CLAIM",
            state="verifying",
            signal_vector={},
            explanation="Manual ownership claim initiated directly from the Found listing. Verification required.",
            decision_rationale="Direct claim without prior lost report; verification required.",
            config_version="v1.0",
        )

    db.add(match_obj)
    db.flush()
    write_audit_log(
        db,
        entity="match",
        entity_id=match_obj.id,
        actor=current_user.id,
        action="match.manual_claim_created",
        after={"found_item_id": found_item.id, "tier": match_obj.tier},
    )
    if found_item.user_id:
        create_notification(
            db,
            found_item.user_id,
            "claim_started",
            "Someone is verifying ownership of your found item",
            f"A claimant opened verification for the {found_item.category} found at {found_item.location_node}.",
            f"/matches/{match_obj.id}",
        )
    db.commit()
    return {"match_id": match_obj.id}


@router.get("/{match_id}/handover", response_model=HandoverOut)
async def get_handover(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> HandoverOut:
    match = db.get(Match, match_id)
    if not match or not _can_view_match(match, current_user):
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "NOT_FOUND", "message": "Match not found or forbidden."}},
        )
    if match.state not in {"verified", "handover", "closed"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "NOT_VERIFIED", "message": "Handover unlocks only after verification is approved."}},
        )
    handover = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if not handover:
        coord = await run_coordinator_agent(
            state=match.state,
            item_title=match.found_item.title,
            location=match.found_item.location_node,
            value_tier=match.found_item.value_tier,
        )
        handover = create_or_get_handover(db, match, coord.handover_instructions, coord.suggested_slots)
        db.commit()
        db.refresh(handover)

    show_otp = _is_claimant_or_owner(match, current_user)
    return HandoverOut(
        id=handover.id,
        match_id=handover.match_id,
        location=handover.location,
        slot_options=handover.slot_options,
        chosen_slot=handover.chosen_slot,
        qr_token=handover.qr_token,
        otp_code=handover.otp_code if show_otp else None,
        instructions=handover.instructions,
        holder_confirmed=handover.holder_confirmed,
        owner_confirmed=handover.owner_confirmed,
        completed_at=handover.completed_at,
    )


@router.post("/{match_id}/handover/choose-slot", response_model=HandoverOut)
async def choose_handover_slot(
    match_id: str,
    payload: ChooseSlotRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> HandoverOut:
    match = db.get(Match, match_id)
    if not match or not _is_claimant_or_owner(match, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Only the verified owner can choose a pickup slot."}},
        )
    handover = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if not handover:
        handover = create_or_get_handover(db, match)
    handover.chosen_slot = payload.slot
    match.state = "handover"
    if match.lost_item:
        match.lost_item.status = "handover"
    match.found_item.status = "handover"

    write_audit_log(
        db,
        entity="handover",
        entity_id=handover.id,
        actor=current_user.id,
        action="handover.slot_chosen",
        after={"chosen_slot": payload.slot},
    )
    if match.found_item.user_id:
        create_notification(
            db,
            match.found_item.user_id,
            "handover_scheduled",
            "Handover slot scheduled",
            f"The verified owner selected pickup slot: {payload.slot} at {handover.location}.",
            f"/matches/{match.id}",
        )
    db.commit()
    db.refresh(handover)
    return HandoverOut(
        id=handover.id,
        match_id=handover.match_id,
        location=handover.location,
        slot_options=handover.slot_options,
        chosen_slot=handover.chosen_slot,
        qr_token=handover.qr_token,
        otp_code=handover.otp_code,
        instructions=handover.instructions,
        holder_confirmed=handover.holder_confirmed,
        owner_confirmed=handover.owner_confirmed,
        completed_at=handover.completed_at,
    )


def _finalize_if_both_confirmed(db: Session, match: Match, handover: Handover) -> None:
    if handover.holder_confirmed and handover.owner_confirmed:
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
                "Item reunited & case closed!",
                f"Handover completed at {handover.location}. Thank you for using Reunite AI.",
                f"/matches/{match.id}",
            )


@router.post("/{match_id}/handover/holder-confirm")
def holder_confirm(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    match = db.get(Match, match_id)
    if not match or (match.found_item.user_id != current_user.id and current_user.role != "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Only the item holder or Security Desk can confirm handover."}},
        )
    handover = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if not handover:
        raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "Handover not initialized."}})
    handover.holder_confirmed = True
    _finalize_if_both_confirmed(db, match, handover)
    write_audit_log(db, entity="handover", entity_id=handover.id, actor=current_user.id, action="handover.holder_confirmed")
    db.commit()
    return {"holder_confirmed": handover.holder_confirmed, "owner_confirmed": handover.owner_confirmed, "match_state": match.state}


@router.post("/{match_id}/handover/owner-confirm")
def owner_confirm(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    match = db.get(Match, match_id)
    if not match or not _is_claimant_or_owner(match, current_user):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Only the verified owner can confirm receipt."}},
        )
    handover = db.scalar(select(Handover).where(Handover.match_id == match.id))
    if not handover:
        raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "Handover not initialized."}})
    handover.owner_confirmed = True
    _finalize_if_both_confirmed(db, match, handover)
    write_audit_log(db, entity="handover", entity_id=handover.id, actor=current_user.id, action="handover.owner_confirmed")
    db.commit()
    return {"holder_confirmed": handover.holder_confirmed, "owner_confirmed": handover.owner_confirmed, "match_state": match.state}
