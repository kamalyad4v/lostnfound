import json
from typing import Any

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_intake
from app.ai.prompts import INTAKE_SYSTEM_PROMPT, IntakeOutput


async def run_intake_agent(report_text: str, form_fields: dict[str, Any]) -> IntakeOutput:
    """Agent 1: Intake (fast model) extracts structured normalized attributes."""
    user_prompt = (
        "Extract structured item fields from this untrusted report payload:\n"
        f"<report>{json.dumps({'text': report_text, 'fields': form_fields}, ensure_ascii=False)}</report>"
    )
    return await gemini_client.generate_structured(
        namespace="intake",
        model_tier="fast",
        system_prompt=INTAKE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=IntakeOutput,
        fallback_fn=lambda: mock_intake(report_text, form_fields),
    )
