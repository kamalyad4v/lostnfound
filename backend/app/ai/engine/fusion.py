import json
from pathlib import Path
from typing import Any

from app.ai.engine.tiers import assign_tier

CONFIG_PATH = Path(__file__).resolve().parent.parent / "config.json"


def load_fusion_config() -> dict[str, Any]:
    return json.loads(CONFIG_PATH.read_text(encoding="utf-8"))


def fuse_signals(
    signals: dict[str, dict[str, Any]],
    *,
    color_conflict: bool = False,
    brand_conflict: bool = False,
    identifier_mismatch: bool = False,
    category_conflict: bool = False,
    impossible_timeline: bool = False,
    exact_identifier_match: bool = False,
    config: dict[str, Any] | None = None,
) -> dict[str, Any]:
    """Deterministic weighted fusion with agreement boost, penalties, and coverage confidence."""
    cfg = config or load_fusion_config()
    weights: dict[str, float] = cfg["weights"]
    penalties: dict[str, float] = cfg["penalties"]
    thresholds: dict[str, float] = cfg["thresholds"]
    version: str = cfg.get("config_version", "v1.0")

    if category_conflict or impossible_timeline:
        reason = "Category conflict" if category_conflict else "Found before lost window"
        return {
            "final_score": 0.0,
            "confidence": 0.0,
            "raw": 0.0,
            "agreement": 0.0,
            "coverage": 0.0,
            "tier": "C",
            "rejected": True,
            "reject_reason": reason,
            "config_version": version,
        }

    available: dict[str, float] = {}
    for sig_name, payload in signals.items():
        if sig_name in weights and payload.get("available") and payload.get("score") is not None:
            available[sig_name] = float(payload["score"])

    if not available:
        return {
            "final_score": 0.0,
            "confidence": 0.0,
            "raw": 0.0,
            "agreement": 0.0,
            "coverage": 0.0,
            "tier": "C",
            "rejected": False,
            "reject_reason": None,
            "config_version": version,
        }

    avail_weight_sum = sum(weights[k] for k in available)
    total_weight_sum = sum(weights.values())
    weighted_sum = sum(weights[k] * available[k] for k in available)

    raw = weighted_sum / avail_weight_sum
    agreement = sum(1 for val in available.values() if val >= thresholds["agreement_cutoff"]) / len(available)
    final = raw * (0.85 + 0.15 * agreement)

    if color_conflict:
        final -= penalties["color_conflict"]
    if brand_conflict:
        final -= penalties["brand_conflict"]
    if identifier_mismatch:
        final -= penalties["identifier_mismatch"]

    final = max(0.0, min(1.0, final))

    if exact_identifier_match:
        final = max(final, 0.99)

    coverage = avail_weight_sum / total_weight_sum if total_weight_sum > 0 else 0.0
    confidence = max(0.0, min(1.0, final * (0.7 + 0.3 * coverage)))
    tier = assign_tier(final, tier_a=thresholds["tier_a"], tier_b=thresholds["tier_b"])

    return {
        "final_score": round(final, 4),
        "confidence": round(confidence, 4),
        "raw": round(raw, 4),
        "agreement": round(agreement, 4),
        "coverage": round(coverage, 4),
        "tier": tier,
        "rejected": False,
        "reject_reason": None,
        "config_version": version,
    }
