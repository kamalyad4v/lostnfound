from datetime import datetime, timedelta, timezone
import re
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Item, Match, User, Verification


def _tokens(text: str) -> set[str]:
    return {t for t in re.findall(r"[a-z0-9]+", text.lower()) if len(t) > 2}


def compute_risk_score(
    *,
    db: Session,
    claimant: User | None,
    match: Match,
    answers_text: list[str] | None = None,
    elapsed_seconds: float | None = None,
) -> tuple[float, list[str]]:
    """Deterministic fraud & abuse risk scoring (0-1). Risk > 0.60 forces human review."""
    risk = 0.0
    flags: list[str] = []

    if claimant is None:
        return 0.0, []

    now = datetime.now(timezone.utc)

    # 1. Many claims by one account in 1 hour (+0.25)
    one_hr_ago = now - timedelta(hours=1)
    recent_claims = db.scalars(
        select(Verification).where(
            Verification.claimant_id == claimant.id,
            Verification.started_at >= one_hr_ago,
        )
    ).all()
    if len(recent_claims) >= 3:
        risk += 0.25
        flags.append("high_claim_velocity")

    # 2. Answers copying public listing wording (+0.25)
    if answers_text and match.found_item:
        pub = match.found_item.public_profile or {}
        pub_text = f"{match.found_item.category} {match.found_item.color or ''} {pub.get('public_description', '')}"
        pub_toks = _tokens(pub_text)
        ans_toks = _tokens(" ".join(answers_text))
        if ans_toks and pub_toks:
            overlap = len(ans_toks & pub_toks) / len(ans_toks)
            if overlap >= 0.70 and len(ans_toks) >= 4:
                risk += 0.25
                flags.append("answers_echo_public_listing")

    # 3. Very fast pasted answers (+0.10)
    if elapsed_seconds is not None and elapsed_seconds < 4.0 and answers_text:
        risk += 0.10
        flags.append("very_fast_answers")

    # 4. Account younger than 24h claiming a high-value item (+0.20)
    created = claimant.created_at
    if created.tzinfo is None:
        created = created.replace(tzinfo=timezone.utc)
    value_tier = match.found_item.value_tier if match.found_item else "medium"
    if (now - created) < timedelta(hours=24) and value_tier == "high":
        risk += 0.20
        flags.append("new_account_high_value")

    # 5. Previous rejected claims (+0.20)
    prior_failed = db.scalars(
        select(Verification).where(
            Verification.claimant_id == claimant.id,
            Verification.result.in_(["failed", "escalated"]),
        )
    ).all()
    if prior_failed:
        risk += 0.20
        flags.append("previous_rejected_claims")

    # 6. Registered name mismatching ID text on item (+0.30)
    if match.found_item:
        for ident in match.found_item.identifiers or []:
            if isinstance(ident, dict) and ident.get("kind") == "name":
                id_name = str(ident.get("value", "")).strip().lower()
                user_name = claimant.name.strip().lower()
                if id_name and user_name:
                    id_parts = set(id_name.split())
                    user_parts = set(user_name.split())
                    if not (id_parts & user_parts) and id_name not in user_name and user_name not in id_name:
                        risk += 0.30
                        flags.append("id_name_mismatch")
                        break

    return round(min(1.0, risk), 3), flags
