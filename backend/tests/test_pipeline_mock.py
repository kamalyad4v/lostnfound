from sqlalchemy import select

from app.ai.trace import trace_bus
from app.db import SessionLocal
from app.models import Item, Match
from app.seed import seed_database


def test_seed_pipeline_matches_4_pairs_and_0_distractors():
    seed_database(reset=True)
    db = SessionLocal()
    try:
        items = db.scalars(select(Item)).all()
        assert len(items) == 12

        matches = db.scalars(select(Match)).all()
        assert len(matches) == 4
        for m in matches:
            assert m.tier in {"A", "B"}
            assert (m.final_score or 0) >= 0.60
            assert m.lost_item.category == m.found_item.category

        # Distractors must remain 'open' with zero matches
        distractor_titles = {
            "Red Steel Water Bottle",
            "Grey Pullover Hoodie",
            "Car Keys with Hyundai Fob",
            "Silver Laptop Charger",
        }
        for it in items:
            if it.title in distractor_titles:
                assert it.status == "open"
    finally:
        db.close()


def test_trace_bus_orders_events():
    rid = "test-report-trace"
    trace_bus.emit(rid, event_type="agent.started", agent="ingest", status="running")
    trace_bus.emit(rid, event_type="agent.completed", agent="ingest", status="done", duration_ms=12)
    trace_bus.emit(rid, event_type="pipeline.completed", agent="pipeline", status="done")

    history = trace_bus.get_history(rid)
    assert [h["agent"] for h in history] == ["ingest", "ingest", "pipeline"]
    assert trace_bus.is_completed(rid) is True
