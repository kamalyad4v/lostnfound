import asyncio
import time
from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.agents.coordinator import run_coordinator_agent
from app.ai.agents.decision import run_decision_agent
from app.ai.agents.intake import run_intake_agent
from app.ai.agents.matcher import run_matcher_agent
from app.ai.agents.vision import run_vision_compare, run_vision_describe
from app.ai.engine.fusion import fuse_signals, load_fusion_config
from app.ai.engine.retrieval import retrieve_top_candidates
from app.ai.engine.risk import compute_risk_score
from app.ai.engine.signals import compute_all_signals
from app.ai.gemini_client import gemini_client
from app.ai.mock_client import mock_embed_image
from app.ai.trace import trace_bus
from app.audit import create_notification, write_audit_log
from app.config import get_settings
from app.db import SessionLocal
from app.models import Item, Match, User


def _item_to_signal_dict(item: Item) -> dict[str, Any]:
    hp = item.hidden_profile or {}
    return {
        "id": item.id,
        "type": item.type,
        "title": item.title,
        "description": item.description,
        "category": item.category,
        "color": item.color,
        "brand": item.brand,
        "marks": hp.get("marks", []),
        "contents": hp.get("contents", []),
        "identifiers": item.identifiers or [],
        "photos": item.photos or [],
        "location_node": item.location_node,
        "time_from": item.time_from,
        "time_to": item.time_to,
        "found_at": item.found_at,
        "embedding_text": item.embedding_text,
        "embedding_image": item.embedding_image,
    }


def _build_profiles(
    item: Item,
    intake_out: Any,
    vision_out: Any | None,
) -> tuple[dict[str, Any], dict[str, Any], list[dict[str, Any]], bool]:
    """Entity Resolution: merge Intake + Vision into public_profile and hidden_profile."""
    intake_cat = intake_out.category if (intake_out.category and intake_out.category != "other") else None
    vision_cat = vision_out.category if (vision_out and vision_out.category and vision_out.category != "other") else None
    category = intake_cat or vision_cat or item.category or "other"
    color = intake_out.color or (vision_out.color if vision_out else None) or item.color
    brand = intake_out.brand or (vision_out.brand if vision_out else None) or item.brand
    color_conflict = bool(
        intake_out.color and vision_out and vision_out.color and intake_out.color.lower() != vision_out.color.lower()
    )

    # Prefer OCR identifiers, merged with user-entered identifiers
    merged_ids: list[dict[str, Any]] = []
    seen: set[str] = set()
    for src in (vision_out.identifiers if vision_out else []) + list(intake_out.identifiers or []):
        val = src.value if hasattr(src, "value") else str(src.get("value", ""))
        kind = src.kind if hasattr(src, "kind") else str(src.get("kind", "other"))
        key = val.strip().upper()
        if key and key not in seen:
            seen.add(key)
            merged_ids.append({"kind": kind, "value": val.strip()})

    marks = list(dict.fromkeys((intake_out.marks or []) + (vision_out.marks if vision_out else [])))
    contents = list(dict.fromkeys((intake_out.contents or []) + (vision_out.contents_visible if vision_out else [])))

    sensitive_photo = bool(vision_out.sensitive) if vision_out else (category == "id_card")
    public_title = f"{(color or '').title()} {category.replace('_', ' ').title()}".strip()
    public_desc = (
        f"A {(color or 'standard').lower()} {category.replace('_', ' ')} "
        f"{'lost' if item.type == 'lost' else 'found'} near {item.location_node}."
    )

    public_profile: dict[str, Any] = {
        "category": category,
        "color": color,
        "location_node": item.location_node,
        "public_title": public_title,
        "public_description": public_desc,
        "color_conflict_flag": color_conflict,
        "value_tier": intake_out.value_tier,
    }
    hidden_profile: dict[str, Any] = {
        "brand": brand,
        "material": intake_out.material or (vision_out.material if vision_out else None),
        "size": intake_out.size,
        "marks": marks,
        "contents": contents,
        "identifiers": merged_ids,
        "clean_description": intake_out.clean_description,
    }
    return public_profile, hidden_profile, merged_ids, sensitive_photo


async def execute_pipeline_for_item(report_id: str, *, emit_trace: bool = True) -> list[Match]:
    """Run the full 10-stage multi-agent AI matching pipeline for a newly created/updated item."""
    settings = get_settings()
    delay_scale = 0.35 if (settings.mock_mode and emit_trace and not settings.TESTING) else 0.0

    db: Session = SessionLocal()
    try:
        try:
            item = db.get(Item, report_id)
        except Exception:
            db.rollback()
            db.close()
            db = SessionLocal()
            item = db.get(Item, report_id)
        if not item:
            return []

        def emit(event_type: str, agent: str, status: str, duration_ms: int | None = None, summary: str = "", payload: dict[str, Any] | None = None) -> None:
            if emit_trace:
                trace_bus.emit(
                    report_id,
                    event_type=event_type,
                    agent=agent,
                    status=status,
                    duration_ms=duration_ms,
                    summary=summary,
                    payload=payload,
                )

        # Stage 1: Ingest
        t0 = time.perf_counter()
        emit("agent.started", "ingest", "running", summary="Normalizing report & media")
        if delay_scale:
            await asyncio.sleep(0.35)
        emit(
            "agent.completed",
            "ingest",
            "done",
            duration_ms=max(25, int((time.perf_counter() - t0) * 1000)),
            summary=f"Stored {item.type} report with {len(item.photos or [])} photo(s)",
        )

        # Stage 2: Parallel extraction (Intake + Vision.describe)
        t_par = time.perf_counter()
        emit("agent.started", "intake", "running", summary="Extracting structured fields")
        if item.photos:
            emit("agent.started", "vision", "running", summary="Analyzing uploaded photo(s) & OCR")
        else:
            emit("agent.started", "vision", "running", summary="Checking photo availability")

        form_fields = {
            "title": item.title,
            "description": item.description,
            "category": item.category,
            "color": item.color,
            "brand": item.brand,
            "marks": (item.hidden_profile or {}).get("marks", []),
            "contents": (item.hidden_profile or {}).get("contents", []),
            "identifiers": item.identifiers or [],
        }

        async def _run_intake():
            if delay_scale:
                await asyncio.sleep(0.55)
            return await run_intake_agent(f"{item.title}. {item.description}", form_fields)

        async def _run_vision():
            if delay_scale:
                await asyncio.sleep(0.70)
            if not item.photos:
                return None
            return await run_vision_describe(item.photos, f"{item.title} {item.description}")

        intake_out, vision_out = await asyncio.gather(_run_intake(), _run_vision())
        par_ms = max(40, int((time.perf_counter() - t_par) * 1000))

        emit(
            "agent.completed",
            "intake",
            "done",
            duration_ms=par_ms,
            summary=f"Extracted: {intake_out.color or ''} {intake_out.brand or ''} {intake_out.category}".replace("  ", " ").strip(),
            payload={"category": intake_out.category, "color": intake_out.color, "brand": intake_out.brand, "value_tier": intake_out.value_tier},
        )
        if vision_out:
            emit(
                "agent.completed",
                "vision",
                "done",
                duration_ms=par_ms,
                summary=f"Visual scan: {vision_out.photo_quality} quality, {len(vision_out.ocr_text)} OCR token(s)",
                payload={"sensitive": vision_out.sensitive, "ocr_text": vision_out.ocr_text},
            )
        else:
            emit(
                "agent.completed",
                "vision",
                "done",
                duration_ms=par_ms,
                summary="No photos attached; falling back to text/geo/time signals",
            )

        # Stage 3: Entity resolution + embeddings
        t3 = time.perf_counter()
        emit("agent.started", "entity_resolution", "running", summary="Merging profiles & redacting hidden details")
        pub, hid, merged_ids, sensitive = _build_profiles(item, intake_out, vision_out)
        item.category = pub["category"]
        item.color = pub["color"] or item.color
        item.brand = hid.get("brand") or item.brand
        item.value_tier = pub["value_tier"]
        item.public_profile = pub
        item.hidden_profile = hid
        item.identifiers = merged_ids
        item.sensitive_photo = sensitive

        embed_str = " ".join(
            [
                item.title,
                item.category,
                item.color or "",
                item.brand or "",
                item.description,
                " ".join(hid.get("marks", [])),
                " ".join(hid.get("contents", [])),
                " ".join(i["value"] for i in merged_ids),
            ]
        )
        item.embedding_text = await gemini_client.embed_text(embed_str)
        item.embedding_image = mock_embed_image(item.photos or [], f"{item.category} {item.color or ''}")
        db.flush()

        emit(
            "agent.completed",
            "entity_resolution",
            "done",
            duration_ms=max(20, int((time.perf_counter() - t3) * 1000)),
            summary=f"Canonical profile built ({len(hid.get('marks', []))} hidden mark(s), {len(merged_ids)} identifier(s))",
            payload={"public_profile": pub, "hidden_count": len(hid.get("marks", [])) + len(hid.get("contents", []))},
        )

        # Stage 0 / Fast-path check: ID card roll number lookup
        if item.type == "found" and item.category == "id_card" and merged_ids:
            for ident in merged_ids:
                if ident["kind"] == "id_no":
                    owner = db.scalar(select(User).where(User.reg_no == ident["value"]))
                    if owner:
                        create_notification(
                            db,
                            owner.id,
                            "id_card_found",
                            "Your Campus ID Card may have been found",
                            f"A matching ID card ({ident['value']}) was reported near {item.location_node}.",
                            f"/found/{item.id}",
                        )

        # Stage 4: Retrieval (Top-20)
        t4 = time.perf_counter()
        emit("agent.started", "retrieval", "running", summary="Searching opposite-type campus reports")
        if delay_scale:
            await asyncio.sleep(0.35)
        candidates = retrieve_top_candidates(db, item, limit=20)
        emit(
            "agent.completed",
            "retrieval",
            "done",
            duration_ms=max(20, int((time.perf_counter() - t4) * 1000)),
            summary=f"Retrieved {len(candidates)} compatible candidate(s)",
        )

        # Stage 5 & 6: Scoring + Fusion
        t5 = time.perf_counter()
        emit("agent.started", "scoring", "running", summary="Computing 8 independent matching signals")
        if delay_scale:
            await asyncio.sleep(0.45)

        cfg = load_fusion_config()
        src_dict = _item_to_signal_dict(item)
        prelim_ranked: list[tuple[float, Item, dict[str, Any], dict[str, bool], dict[str, Any]]] = []

        for cand in candidates:
            cand_dict = _item_to_signal_dict(cand)
            lost_d = src_dict if item.type == "lost" else cand_dict
            found_d = cand_dict if item.type == "lost" else src_dict
            sigs, flags = compute_all_signals(lost_d, found_d)
            fused = fuse_signals(sigs, **flags, config=cfg)
            if not fused["rejected"]:
                prelim_ranked.append((fused["final_score"], cand, sigs, flags, fused))

        prelim_ranked.sort(key=lambda x: x[0], reverse=True)
        # When photos exist, compare up to Top-6 candidates visually against the Found section photos
        compare_limit = 6 if item.photos else 3
        top_candidates = prelim_ranked[:compare_limit]

        refined_candidates: list[tuple[Item, dict[str, Any], dict[str, bool], dict[str, Any]]] = []
        visual_compares_run = 0
        for _, cand, sigs, flags, fused in top_candidates:
            cand_dict = _item_to_signal_dict(cand)
            lost_d = src_dict if item.type == "lost" else cand_dict
            found_d = cand_dict if item.type == "lost" else src_dict
            if lost_d["photos"] and found_d["photos"]:
                vc = await run_vision_compare(lost_d["photos"], found_d["photos"], lost_d, found_d)
                visual_compares_run += 1
                reason = ", ".join(vc.matching_features[:2]) or "Visual comparison"
                sigs, flags = compute_all_signals(
                    lost_d,
                    found_d,
                    vision_compare_score=vc.same_item_likelihood,
                    vision_compare_reason=reason,
                )
                fused = fuse_signals(sigs, **flags, config=cfg)
            refined_candidates.append((cand, sigs, flags, fused))

        refined_candidates.sort(key=lambda x: x[3]["final_score"], reverse=True)
        refined_top3 = refined_candidates[:3]

        emit(
            "agent.completed",
            "scoring",
            "done",
            duration_ms=max(30, int((time.perf_counter() - t5) * 1000)),
            summary=(
                f"Scored {len(prelim_ranked)} pair(s); compared image against {visual_compares_run} found photo(s)"
                if visual_compares_run
                else f"Scored {len(prelim_ranked)} pair(s) across available signals"
            ),
        )

        # Stage 6b: Fusion & Tier routing
        t6 = time.perf_counter()
        emit("agent.started", "fusion", "running", summary="Fusing signals & applying policy thresholds")
        tier_b_cutoff = cfg["thresholds"]["tier_b"]
        qualified = [entry for entry in refined_top3 if entry[3]["final_score"] >= tier_b_cutoff and not entry[3]["rejected"]]
        qualified.sort(key=lambda x: x[3]["final_score"], reverse=True)
        qualified = qualified[:3]
        emit(
            "agent.completed",
            "fusion",
            "done",
            duration_ms=max(15, int((time.perf_counter() - t6) * 1000)),
            summary=f"{len(qualified)} match(es) cleared Tier B/A threshold (>= {int(tier_b_cutoff * 100)}%)",
        )

        # Stage 7, 8, 9: Matcher, Decision, Coordinator for qualified matches
        created_matches: list[Match] = []
        if qualified:
            t7 = time.perf_counter()
            emit("agent.started", "matcher", "running", summary="Generating explainable match summaries")
            emit("agent.started", "decision", "running", summary="Applying risk & policy routing")
            emit("agent.started", "coordinator", "running", summary="Drafting safe alerts & handover slots")
            if delay_scale:
                await asyncio.sleep(0.45)

            for cand, sigs, flags, fused in qualified:
                lost_item = item if item.type == "lost" else cand
                found_item = cand if item.type == "lost" else item
                lost_d = _item_to_signal_dict(lost_item)
                found_d = _item_to_signal_dict(found_item)

                matcher_out = await run_matcher_agent(lost_d, found_d, sigs, fused["final_score"])

                existing_match = db.scalar(
                    select(Match).where(
                        Match.lost_item_id == lost_item.id,
                        Match.found_item_id == found_item.id,
                    )
                )
                if existing_match:
                    match_obj = existing_match
                else:
                    match_obj = Match(
                        lost_item_id=lost_item.id,
                        found_item_id=found_item.id,
                        claimant_id=lost_item.user_id,
                    )
                    db.add(match_obj)

                match_obj.final_score = fused["final_score"]
                match_obj.confidence = fused["confidence"]
                match_obj.tier = fused["tier"]
                match_obj.signal_vector = sigs
                match_obj.explanation = matcher_out.summary
                match_obj.config_version = fused["config_version"]
                match_obj.found_item = found_item
                match_obj.lost_item = lost_item

                claimant_user = db.get(User, lost_item.user_id) if lost_item.user_id else None
                risk_score, risk_flags = compute_risk_score(db=db, claimant=claimant_user, match=match_obj)
                match_obj.risk_score = risk_score
                match_obj.risk_flags = risk_flags

                state, rationale = await run_decision_agent(
                    tier=fused["tier"],
                    final_score=fused["final_score"],
                    verification_result=None,
                    trust_score=None,
                    risk_score=risk_score,
                    value_tier=found_item.value_tier,
                )
                if match_obj.state not in {"verified", "handover", "closed"}:
                    match_obj.state = state
                match_obj.decision_rationale = rationale
                db.flush()

                coord = await run_coordinator_agent(
                    state=match_obj.state,
                    item_title=lost_item.title,
                    location=found_item.location_node,
                    value_tier=found_item.value_tier,
                )

                # Notify both parties anonymously
                if lost_item.user_id:
                    create_notification(
                        db,
                        lost_item.user_id,
                        "match_found",
                        f"Possible match found ({int(round(fused['confidence'] * 100))}% confidence)",
                        coord.owner_message,
                        f"/matches/{match_obj.id}",
                    )
                if found_item.user_id:
                    create_notification(
                        db,
                        found_item.user_id,
                        "possible_owner",
                        "Possible owner identified for found item",
                        coord.finder_message,
                        f"/matches/{match_obj.id}",
                    )

                write_audit_log(
                    db,
                    entity="match",
                    entity_id=match_obj.id,
                    actor="pipeline",
                    action="match.created_or_updated",
                    after={
                        "final_score": match_obj.final_score,
                        "confidence": match_obj.confidence,
                        "tier": match_obj.tier,
                        "state": match_obj.state,
                    },
                    reason=rationale,
                )
                created_matches.append(match_obj)

            ms_tail = max(30, int((time.perf_counter() - t7) * 1000))
            emit("agent.completed", "matcher", "done", duration_ms=ms_tail, summary=f"Explained {len(created_matches)} candidate match(es)")
            emit("agent.completed", "decision", "done", duration_ms=ms_tail, summary=f"Routed top match to '{created_matches[0].state}'")
            emit("agent.completed", "coordinator", "done", duration_ms=ms_tail, summary="Sent private alerts to owner and finder")

            item.status = "matched"
            for m in created_matches:
                other = m.found_item if item.type == "lost" else m.lost_item
                if other and other.status == "open":
                    other.status = "matched"
        else:
            item.status = "open"
            emit("agent.completed", "matcher", "done", duration_ms=10, summary="No candidates above threshold; added to active watch-list")
            emit("agent.completed", "decision", "done", duration_ms=10, summary="Listed publicly in campus section (status: open)")
            emit("agent.completed", "coordinator", "done", duration_ms=10, summary="Continuous matching armed for future reports")

        write_audit_log(
            db,
            entity="item",
            entity_id=item.id,
            actor="pipeline",
            action="item.processed",
            after={"status": item.status, "matches_created": len(created_matches)},
        )
        db.commit()

        emit(
            "pipeline.completed",
            "pipeline",
            "done",
            summary=f"Pipeline finished: {len(created_matches)} match(es)",
            payload={
                "status": item.status,
                "match_count": len(created_matches),
                "mock_mode": gemini_client.last_used_mock,
            },
        )
        return created_matches
    except Exception as exc:
        if emit_trace:
            trace_bus.emit(
                report_id,
                event_type="pipeline.completed",
                agent="pipeline",
                status="error",
                summary=f"Pipeline fallback completed ({exc})",
                payload={"error": str(exc)},
            )
        raise
    finally:
        db.close()
