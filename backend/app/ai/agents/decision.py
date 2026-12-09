import json
from typing import Any

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_decision_rationale
from app.ai.prompts import DECISION_SYSTEM_PROMPT, DecisionRationaleOutput


def decide_route(
    *,
    tier: str,
    final_score: float | None,
    verification_result: str | None,
    trust_score: float | None,
    risk_score: float,
    value_tier: str,
    risk_escalate_threshold: float = 0.60,
    verification_pass: float = 0.75,
    verification_borderline: float = 0.50,
) -> str:
    """Deterministic policy table (Section 10.6) returning match state."""
    if tier == "C":
        return "candidate"  # wait / watch-list (no match row created below 0.60 normally)

    if verification_result in {"failed", "escalated"}:
        return "rejected" if verification_result == "failed" else "needs_review"

    if verification_result is None or verification_result == "pending":
        # Initial pipeline state before verification
        if risk_score > risk_escalate_threshold:
            return "needs_review"
        return "verifying"

    if verification_result == "borderline":
        return "needs_review"

    if verification_result == "passed":
        if risk_score > risk_escalate_threshold:
            return "needs_review"
        if value_tier == "high":
            # High-value items always require Security Desk confirmation even after passing verification
            return "needs_review"
        if trust_score is not None and trust_score < verification_pass:
            if trust_score >= verification_borderline:
                return "needs_review"
            return "rejected"
        return "verified"

    return "needs_review"


async def run_decision_agent(
    *,
    tier: str,
    final_score: float | None,
    verification_result: str | None,
    trust_score: float | None,
    risk_score: float,
    value_tier: str,
) -> tuple[str, str]:
    """Apply deterministic policy table and generate human-readable audit rationale."""
    state = decide_route(
        tier=tier,
        final_score=final_score,
        verification_result=verification_result,
        trust_score=trust_score,
        risk_score=risk_score,
        value_tier=value_tier,
    )
    payload = {
        "state": state,
        "tier": tier,
        "final_score": final_score,
        "verification_result": verification_result,
        "trust_score": trust_score,
        "risk_score": risk_score,
        "value_tier": value_tier,
    }
    res = await gemini_client.generate_structured(
        namespace="decision_rationale",
        model_tier="fast",
        system_prompt=DECISION_SYSTEM_PROMPT,
        user_prompt=f"Summarize this policy outcome:\n<decision>{json.dumps(payload)}</decision>",
        schema=DecisionRationaleOutput,
        fallback_fn=lambda: mock_decision_rationale(state, tier, final_score, risk_score, value_tier),
    )
    return state, res.rationale
