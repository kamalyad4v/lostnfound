import math

from app.ai.engine.fusion import fuse_signals


def test_worked_example_wallet_pair():
    """Section 15 worked example: 6 available signals (evidence & registry unavailable)."""
    signals = {
        "visual": {"score": 0.82, "reason": "Same shape & black leather", "available": True},
        "text": {"score": 0.88, "reason": "Category, color, brand, scratch agree", "available": True},
        "ocr": {"score": 0.97, "reason": "Name on ID matches reporter", "available": True},
        "geo": {"score": 0.95, "reason": "Same building (Library)", "available": True},
        "temporal": {"score": 0.93, "reason": "Found 20m after window", "available": True},
        "registry": {"score": None, "reason": "Unavailable in MVP", "available": False},
        "evidence": {"score": None, "reason": "Unavailable in MVP", "available": False},
        "prior": {"score": 0.80, "reason": "Wallets common at library", "available": True},
    }
    res = fuse_signals(signals)
    assert res["rejected"] is False
    assert math.isclose(res["coverage"], 0.87, abs_tol=1e-4)
    assert math.isclose(res["agreement"], 1.0, abs_tol=1e-4)
    assert 0.88 <= res["final_score"] <= 0.90
    assert res["tier"] == "B"
    assert res["confidence"] < res["final_score"]  # penalized slightly by 0.87 coverage


def test_category_conflict_rejected():
    signals = {
        "text": {"score": 0.8, "reason": "", "available": True},
        "geo": {"score": 1.0, "reason": "", "available": True},
    }
    res = fuse_signals(signals, category_conflict=True)
    assert res["rejected"] is True
    assert res["final_score"] == 0.0
    assert res["tier"] == "C"


def test_found_before_lost_rejected():
    signals = {
        "text": {"score": 0.9, "reason": "", "available": True},
        "temporal": {"score": 0.0, "reason": "Impossible", "available": True},
    }
    res = fuse_signals(signals, impossible_timeline=True)
    assert res["rejected"] is True
    assert res["final_score"] == 0.0
    assert res["tier"] == "C"


def test_identifier_mismatch_penalty():
    signals = {
        "text": {"score": 0.85, "reason": "", "available": True},
        "ocr": {"score": 0.0, "reason": "Mismatch", "available": True},
        "geo": {"score": 0.90, "reason": "", "available": True},
    }
    res = fuse_signals(signals, identifier_mismatch=True)
    assert res["final_score"] < 0.50
    assert res["tier"] == "C"


def test_exact_identifier_fast_path():
    signals = {
        "text": {"score": 0.65, "reason": "", "available": True},
        "ocr": {"score": 1.0, "reason": "Exact serial", "available": True},
    }
    res = fuse_signals(signals, exact_identifier_match=True)
    assert res["final_score"] >= 0.99
    assert res["tier"] == "A"


def test_single_signal_only_lower_confidence():
    signals = {
        "text": {"score": 0.85, "reason": "Text only", "available": True},
        "visual": {"score": None, "reason": "", "available": False},
        "ocr": {"score": None, "reason": "", "available": False},
        "geo": {"score": None, "reason": "", "available": False},
        "temporal": {"score": None, "reason": "", "available": False},
        "registry": {"score": None, "reason": "", "available": False},
        "evidence": {"score": None, "reason": "", "available": False},
        "prior": {"score": None, "reason": "", "available": False},
    }
    res = fuse_signals(signals)
    assert res["final_score"] > 0.70
    assert math.isclose(res["coverage"], 0.20, abs_tol=1e-4)
    assert res["confidence"] < res["final_score"] * 0.80
