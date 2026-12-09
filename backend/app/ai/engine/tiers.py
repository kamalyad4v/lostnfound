def assign_tier(final_score: float, tier_a: float = 0.90, tier_b: float = 0.60) -> str:
    """Assign confidence tier A (High), B (Medium), or C (Low)."""
    if final_score >= tier_a:
        return "A"
    if final_score >= tier_b:
        return "B"
    return "C"
