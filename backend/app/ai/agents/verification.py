import json
from typing import Any

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_verification_generate, mock_verification_grade
from app.ai.prompts import (
    VERIFICATION_GENERATE_SYSTEM_PROMPT,
    VERIFICATION_GRADE_SYSTEM_PROMPT,
    VerificationGenerateOutput,
    VerificationGradeOutput,
)


async def run_verification_generate(
    hidden_profile: dict[str, Any],
    public_profile: dict[str, Any],
) -> VerificationGenerateOutput:
    """Agent 4 (generate): generates 3 ownership questions + 1 decoy from hidden profile."""
    user_prompt = (
        f"<hidden_profile>{json.dumps(hidden_profile, default=str)}</hidden_profile>\n"
        f"<public_profile>{json.dumps(public_profile, default=str)}</public_profile>"
    )
    return await gemini_client.generate_structured(
        namespace="verification_generate",
        model_tier="pro",
        system_prompt=VERIFICATION_GENERATE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=VerificationGenerateOutput,
        fallback_fn=lambda: mock_verification_generate(hidden_profile, public_profile),
    )


async def run_verification_grade(
    questions: list[dict[str, Any]],
    answers: dict[str, str],
) -> VerificationGradeOutput:
    """Agent 4 (grade): semantically grades claimant answers including decoy trap."""
    expected_payload = [
        {"id": q["id"], "question": q["question"], "expected": q["expected_answer"], "is_decoy": q.get("is_decoy", False)}
        for q in questions
    ]
    user_prompt = (
        f"<expected>{json.dumps(expected_payload, default=str)}</expected>\n"
        f"<answers>{json.dumps(answers, default=str)}</answers>"
    )
    return await gemini_client.generate_structured(
        namespace="verification_grade",
        model_tier="fast",
        system_prompt=VERIFICATION_GRADE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=VerificationGradeOutput,
        fallback_fn=lambda: mock_verification_grade(questions, answers),
    )
