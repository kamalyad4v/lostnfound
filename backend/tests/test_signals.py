from datetime import datetime, timedelta, timezone
import math

from app.ai.engine.geo import get_prior_probability, shortest_walking_distance
from app.ai.engine.signals import compute_all_signals


def test_geo_dijkstra_and_signal():
    assert shortest_walking_distance("LIBRARY", "LIBRARY") == 0.0
    d = shortest_walking_distance("LIBRARY", "BLK-B")
    assert d == 75.0
    d_multi = shortest_walking_distance("MAIN-GATE", "LIBRARY")
    assert d_multi == 165.0  # MAIN-GATE -> SEC-DESK (25) -> LIBRARY (140)


def test_temporal_and_impossible_timeline():
    now = datetime.now(timezone.utc)
    lost = {
        "category": "wallet",
        "color": "black",
        "title": "Black wallet",
        "description": "Lost wallet",
        "location_node": "LIBRARY",
        "time_from": now - timedelta(hours=2),
        "time_to": now - timedelta(hours=1),
        "photos": [],
    }
    found_before = {
        "category": "wallet",
        "color": "black",
        "title": "Black wallet",
        "description": "Found wallet",
        "location_node": "LIBRARY",
        "found_at": now - timedelta(hours=3),
        "photos": [],
    }
    sigs, flags = compute_all_signals(lost, found_before)
    assert flags["impossible_timeline"] is True
    assert sigs["temporal"]["score"] == 0.0

    found_after = {**found_before, "found_at": now}  # 1h after time_to
    sigs2, flags2 = compute_all_signals(lost, found_after)
    assert flags2["impossible_timeline"] is False
    assert math.isclose(sigs2["temporal"]["score"], math.exp(-1.0 / 12.0), rel_tol=1e-2)


def test_ocr_and_visual_signals():
    now = datetime.now(timezone.utc)
    lost = {
        "category": "calculator",
        "color": "black",
        "brand": "Casio",
        "title": "Casio fx-991EX",
        "description": "Calculator with RAVI engraved",
        "identifiers": [{"kind": "name", "value": "RAVI"}],
        "location_node": "BLK-C",
        "time_from": now - timedelta(hours=2),
        "time_to": now - timedelta(hours=1),
        "photos": [],
    }
    found_match = {
        **lost,
        "identifiers": [{"kind": "name", "value": "RAVI"}],
        "found_at": now,
    }
    sigs, flags = compute_all_signals(lost, found_match)
    assert sigs["visual"]["available"] is False
    assert sigs["visual"]["score"] is None
    assert sigs["ocr"]["score"] == 1.0
    assert flags["exact_identifier_match"] is True

    found_mismatch = {
        **lost,
        "identifiers": [{"kind": "name", "value": "KUMAR"}],
        "found_at": now,
    }
    sigs_m, flags_m = compute_all_signals(lost, found_mismatch)
    assert sigs_m["ocr"]["score"] == 0.0
    assert flags_m["identifier_mismatch"] is True


def test_prior_signal():
    p = get_prior_probability("wallet", "LIBRARY")
    assert 0.6 <= p <= 0.9
