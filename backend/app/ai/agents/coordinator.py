import json

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_coordinator
from app.ai.prompts import COORDINATOR_SYSTEM_PROMPT, CoordinatorOutput


async def run_coordinator_agent(
    *,
    state: str,
    item_title: str,
    location: str,
    value_tier: str,
) -> CoordinatorOutput:
    """Agent 6: Coordinator (fast model) drafts safe notifications and handover guidance."""
    user_prompt = (
        "Draft owner/finder messages, handover instructions, and 3 pickup slots.\n"
        f"<context>{json.dumps({'state': state, 'item_title': item_title, 'location': location, 'value_tier': value_tier})}</context>"
    )
    return await gemini_client.generate_structured(
        namespace="coordinator",
        model_tier="fast",
        system_prompt=COORDINATOR_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=CoordinatorOutput,
        fallback_fn=lambda: mock_coordinator(state, item_title, location),
    )
