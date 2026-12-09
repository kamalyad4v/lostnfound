import json
from typing import Any

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_matcher_explain
from app.ai.prompts import MATCHER_SYSTEM_PROMPT, MatcherOutput


async def run_matcher_agent(
    lost_profile: dict[str, Any],
    found_profile: dict[str, Any],
    signals: dict[str, dict[str, Any]],
    final_score: float,
) -> MatcherOutput:
    """Agent 3: Matcher (pro model) explains why two items may or may not match."""
    user_prompt = (
        f"<profiles>{json.dumps({'lost': lost_profile, 'found': found_profile}, default=str)}</profiles>\n"
        f"<signals>{json.dumps({'signals': signals, 'final_score': final_score}, default=str)}</signals>"
    )
    return await gemini_client.generate_structured(
        namespace="matcher",
        model_tier="pro",
        system_prompt=MATCHER_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=MatcherOutput,
        fallback_fn=lambda: mock_matcher_explain(lost_profile, found_profile, signals, final_score),
    )
