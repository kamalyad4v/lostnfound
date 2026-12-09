from datetime import datetime, timedelta, timezone
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.agents.coordinator import run_coordinator_agent
from app.ai.agents.decision import decide_route
from app.ai.agents.verification import run_verification_generate, run_verification_grade
from app.ai.engine.risk import compute_risk_score
from app.audit import create_notification, write_audit_log
from app.db import get_db
from app.deps import get_current_user
from app.models import Match, User, Verification
from app.routers.matches import create_or_get_handover
from app.schemas import (
    VerificationAnswerRequest,
    VerificationAnswerResponse,
    VerificationQuestionPublic,
    VerificationStartResponse,
)
from app.security import rate_limiter

router = APIRouter(prefix="/api/matches", tags=["verification"])


def _check_claimant(match: Match, user: User) -> None:
    is_owner = bool(match.lost_item and match.lost_item.user_id == user.id)
    is_claimant = match.claimant_id == user.id
    if not (is_owner or is_claimant or user.role == "admin"):
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Only the owner/claimant can verify this match."}},
        )


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo else dt.replace(tzinfo=timezone.utc)


@router.post("/{match_id}/verification/start", response_model=VerificationStartResponse)
async def start_verification(
    match_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VerificationStartResponse:
    match = db.get(Match, match_id)
    if not match:
        raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "Match not found."}})
    _check_claimant(match, current_user)

    verif = db.scalar(select(Verification).where(Verification.match_id == match.id))
    now = datetime.now(timezone.utc)
    if verif and verif.locked_until and _ensure_utc(verif.locked_until) > now:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail={
                "error": {
                    "code": "VERIFICATION_LOCKED",
                    "message": "Too many failed verification attempts. Locked for 24 hours and escalated to Security Desk.",
                }
            },
        )

    if not verif:
        risk_score, risk_flags = compute_risk_score(db=db, claimant=current_user, match=match)
        match.risk_score = risk_score
        match.risk_flags = risk_flags

        hidden_profile = dict(match.found_item.hidden_profile or {})
        hidden_profile.setdefault("identifiers", match.found_item.identifiers or [])
        gen = await run_verification_generate(hidden_profile, match.found_item.public_profile or {})

        verif = Verification(
            match_id=match.id,
            claimant_id=current_user.id,
            questions_json=[q.model_dump() for q in gen.questions],
            attempts=3,
            result="pending",
        )
        db.add(verif)
        if match.state == "candidate":
            match.state = "verifying"
        write_audit_log(
            db,
            entity="verification",
            entity_id=match.id,
            actor="verification_agent",
            action="verification.started",
            after={"question_count": len(gen.questions), "risk_score": risk_score},
        )
        db.commit()
        db.refresh(verif)

    public_questions = [
        VerificationQuestionPublic(id=q["id"], type=q["type"], question=q["question"])
        for q in (verif.questions_json or [])
    ]
    return VerificationStartResponse(
        verification_id=verif.id,
        match_id=match.id,
        attempts_left=verif.attempts,
        locked_until=verif.locked_until,
        result=verif.result,
        questions=public_questions,
    )


@router.post("/{match_id}/verification/answer", response_model=VerificationAnswerResponse)
async def submit_verification_answers(
    match_id: str,
    payload: VerificationAnswerRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> VerificationAnswerResponse:
    rate_limiter.check(f"verif:answer:{current_user.id}:{match_id}", limit=10, window_seconds=3600)

    match = db.get(Match, match_id)
    if not match:
        raise HTTPException(status_code=404, detail={"error": {"code": "NOT_FOUND", "message": "Match not found."}})
    _check_claimant(match, current_user)

    verif = db.scalar(select(Verification).where(Verification.match_id == match.id))
    if not verif:
        raise HTTPException(
            status_code=400,
            detail={"error": {"code": "NOT_STARTED", "message": "Start verification first."}},
        )

    now = datetime.now(timezone.utc)
    if verif.locked_until and _ensure_utc(verif.locked_until) > now:
        raise HTTPException(
            status_code=status.HTTP_423_LOCKED,
            detail={"error": {"code": "VERIFICATION_LOCKED", "message": "Verification is locked for 24 hours."}},
        )
    if verif.result == "passed":
        return VerificationAnswerResponse(
            trust_score=verif.trust_score or 1.0,
            result="passed",
            attempts_left=verif.attempts,
            locked_until=None,
            next="handover",
            grades=verif.grades_json or [],
            match_state=match.state,
        )

    answer_map = {a.id: a.answer for a in payload.answers}
    questions = list(verif.questions_json or [])

    # Update risk with actual answers + elapsed time
    elapsed = payload.elapsed_seconds
    if elapsed is None and verif.started_at:
        elapsed = (now - _ensure_utc(verif.started_at)).total_seconds()
    risk_score, risk_flags = compute_risk_score(
        db=db,
        claimant=current_user,
        match=match,
        answers_text=list(answer_map.values()),
        elapsed_seconds=elapsed,
    )
    match.risk_score = risk_score
    match.risk_flags = risk_flags

    grade_out = await run_verification_grade(questions, answer_map)
    grade_by_id = {g.id: g for g in grade_out.grades}

    decoy_passed = True
    non_decoy_scores: list[float] = []
    grades_dump: list[dict[str, Any]] = []

    for q in questions:
        qid = q["id"]
        g = grade_by_id.get(qid)
        sc = float(g.score) if g else 0.0
        note = g.note if g else "Not graded"
        if q.get("is_decoy"):
            if sc < 1.0:
                decoy_passed = False
        else:
            non_decoy_scores.append(sc)
        grades_dump.append({"id": qid, "score": sc, "note": note, "is_decoy": bool(q.get("is_decoy"))})

    trust_score = round(sum(non_decoy_scores) / max(1, len(non_decoy_scores)), 3)
    verif.answers_json = [{"id": k, "answer": v} for k, v in answer_map.items()]
    verif.grades_json = grades_dump
    verif.trust_score = trust_score

    clarifying_q: VerificationQuestionPublic | None = None
    next_action = "retry"

    if decoy_passed and trust_score >= 0.75:
        verif.result = "passed"
        new_state = decide_route(
            tier=match.tier,
            final_score=match.final_score,
            verification_result="passed",
            trust_score=trust_score,
            risk_score=risk_score,
            value_tier=match.found_item.value_tier,
        )
        match.state = new_state
        if new_state == "verified":
            coord = await run_coordinator_agent(
                state=new_state,
                item_title=match.found_item.title,
                location=match.found_item.location_node,
                value_tier=match.found_item.value_tier,
            )
            create_or_get_handover(db, match, coord.handover_instructions, coord.suggested_slots)
            next_action = "handover"
            create_notification(
                db,
                current_user.id,
                "verification_passed",
                "Ownership verified!",
                "Choose your pickup slot to receive your handover QR code & OTP.",
                f"/matches/{match.id}",
            )
            if match.found_item.user_id:
                create_notification(
                    db,
                    match.found_item.user_id,
                    "owner_verified",
                    "Owner verified for your found item",
                    "The claimant passed verification. Handover coordination is ready.",
                    f"/matches/{match.id}",
                )
        else:
            # High value or high risk -> Security Desk human review
            next_action = "human_review"
            create_notification(
                db,
                current_user.id,
                "needs_review",
                "Verification passed – Security Desk review queued",
                "Because this is a high-value/flagged item, Security Desk will confirm handover shortly.",
                f"/matches/{match.id}",
            )
    elif decoy_passed and 0.50 <= trust_score < 0.75 and not verif.clarifying_used:
        verif.clarifying_used = True
        verif.result = "borderline"
        extra = {
            "id": "q_clarify",
            "type": "appearance",
            "question": "Your answers were close! Please share one more specific detail (brand, exact pocket item, or mark location).",
            "expected_answer": ", ".join(
                [str((match.found_item.hidden_profile or {}).get("brand") or "")]
                + [str(x) for x in ((match.found_item.hidden_profile or {}).get("marks") or [])]
                + [str(x) for x in ((match.found_item.hidden_profile or {}).get("contents") or [])]
            ),
            "is_decoy": False,
        }
        verif.questions_json = questions + [extra]
        clarifying_q = VerificationQuestionPublic(id=extra["id"], type=extra["type"], question=extra["question"])
        match.state = "verifying"
        next_action = "clarify"
    else:
        verif.attempts = max(0, verif.attempts - 1)
        if verif.attempts == 0:
            verif.locked_until = now + timedelta(hours=24)
            verif.result = "escalated"
            match.state = "needs_review"
            next_action = "locked"
            create_notification(
                db,
                current_user.id,
                "verification_failed",
                "Verification locked (24h)",
                "Maximum attempts reached. This case has been escalated to the Security Desk.",
                f"/matches/{match.id}",
            )
        else:
            verif.result = "failed"
            match.state = "verifying"
            next_action = "retry"

    write_audit_log(
        db,
        entity="verification",
        entity_id=verif.id,
        actor=current_user.id,
        action="verification.answered",
        after={
            "trust_score": trust_score,
            "decoy_passed": decoy_passed,
            "result": verif.result,
            "attempts_left": verif.attempts,
            "match_state": match.state,
        },
    )
    db.commit()

    return VerificationAnswerResponse(
        trust_score=trust_score,
        result=verif.result,
        attempts_left=verif.attempts,
        locked_until=verif.locked_until,
        next=next_action,
        grades=grades_dump,
        clarifying_question=clarifying_q,
        match_state=match.state,
    )
