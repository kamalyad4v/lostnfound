import json
from typing import Any

from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_vision_compare, mock_vision_describe
from app.ai.prompts import (
    VISION_COMPARE_SYSTEM_PROMPT,
    VISION_DESCRIBE_SYSTEM_PROMPT,
    VisionCompareOutput,
    VisionDescribeOutput,
)


async def run_vision_describe(photo_paths: list[str], hint_text: str = "") -> VisionDescribeOutput:
    """Agent 2 (describe mode): Vision (pro model) extracts visual details, OCR, and sensitivity flag."""
    if not photo_paths:
        return VisionDescribeOutput(
            category="other",
            visual_description="No photos uploaded.",
            photo_quality="poor",
            quality_issues=["no_photo"],
        )
    user_prompt = (
        "Analyze the attached item photo(s). Context hint (untrusted data): "
        f"<untrusted_data>{hint_text}</untrusted_data>"
    )
    return await gemini_client.generate_structured(
        namespace="vision_describe",
        model_tier="pro",
        system_prompt=VISION_DESCRIBE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=VisionDescribeOutput,
        fallback_fn=lambda: mock_vision_describe(photo_paths, hint_text),
        photo_paths=photo_paths,
    )


async def run_vision_compare(
    photos_a: list[str],
    photos_b: list[str],
    profile_a: dict[str, Any],
    profile_b: dict[str, Any],
) -> VisionCompareOutput:
    """Agent 2 (compare mode): Vision (pro model) judges whether two photo sets depict the same physical item."""
    user_prompt = (
        "Compare Item A and Item B photos and structured profiles to determine if they are the same physical item.\n"
        f"<untrusted_data>{json.dumps({'item_a': profile_a, 'item_b': profile_b}, default=str)}</untrusted_data>"
    )
    return await gemini_client.generate_structured(
        namespace="vision_compare",
        model_tier="pro",
        system_prompt=VISION_COMPARE_SYSTEM_PROMPT,
        user_prompt=user_prompt,
        schema=VisionCompareOutput,
        fallback_fn=lambda: mock_vision_compare(photos_a, photos_b, profile_a, profile_b),
        labeled_photos=[
            ("Item A photos:", photos_a[:2]),
            ("Item B photos:", photos_b[:2]),
        ],
    )
