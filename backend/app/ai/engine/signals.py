from datetime import datetime, timezone
import math
from typing import Any

import numpy as np
from rapidfuzz import fuzz

from app.ai.engine.geo import get_prior_probability, shortest_walking_distance

COMPATIBLE_CATEGORIES: dict[str, set[str]] = {
    "wallet": {"wallet", "id_card", "other"},
    "id_card": {"id_card", "wallet", "other"},
    "earphones": {"earphones", "other"},
    "charger": {"charger", "other"},
    "bag": {"bag", "other"},
    "calculator": {"calculator", "stationery", "other"},
    "stationery": {"stationery", "calculator", "other"},
    "book": {"book", "stationery", "other"},
    "bottle": {"bottle", "other"},
    "keys": {"keys", "other"},
    "phone": {"phone", "other"},
    "laptop": {"laptop", "other"},
    "watch": {"watch", "other"},
    "glasses": {"glasses", "other"},
    "clothing": {"clothing", "other"},
    "umbrella": {"umbrella", "other"},
    "other": {"other", "bag", "wallet", "earphones", "charger", "bottle", "book", "stationery", "keys", "glasses", "watch", "clothing", "umbrella"},
}

COLOR_GROUPS = [
    {"navy", "blue", "dark blue"},
    {"grey", "gray", "silver"},
    {"black", "charcoal"},
    {"brown", "tan", "beige"},
]


def _colors_match(c1: str | None, c2: str | None) -> tuple[bool, bool]:
    """Return (matches, conflicts)."""
    if not c1 or not c2:
        return False, False
    a, b = c1.strip().lower(), c2.strip().lower()
    if a == b:
        return True, False
    for grp in COLOR_GROUPS:
        if a in grp and b in grp:
            return True, False
    return False, True


def are_categories_compatible(cat_a: str, cat_b: str) -> bool:
    a, b = (cat_a or "other").lower(), (cat_b or "other").lower()
    if a == b:
        return True
    return b in COMPATIBLE_CATEGORIES.get(a, {a, "other"}) or a in COMPATIBLE_CATEGORIES.get(b, {b, "other"})


def cosine_similarity(vec_a: list[float] | None, vec_b: list[float] | None) -> float | None:
    if not vec_a or not vec_b or len(vec_a) != len(vec_b):
        return None
    a = np.asarray(vec_a, dtype=np.float64)
    b = np.asarray(vec_b, dtype=np.float64)
    na = float(np.linalg.norm(a))
    nb = float(np.linalg.norm(b))
    if na == 0.0 or nb == 0.0:
        return None
    sim = float(np.dot(a, b) / (na * nb))
    return max(0.0, min(1.0, sim))


def _ensure_utc(dt: datetime | None) -> datetime | None:
    if dt is None:
        return None
    return dt if dt.tzinfo is not None else dt.replace(tzinfo=timezone.utc)


def compute_all_signals(
    lost: dict[str, Any],
    found: dict[str, Any],
    *,
    vision_compare_score: float | None = None,
    vision_compare_reason: str | None = None,
) -> tuple[dict[str, dict[str, Any]], dict[str, bool]]:
    """Compute the 8 deterministic matching signals + conflict/fast-path flags."""
    flags = {
        "category_conflict": False,
        "color_conflict": False,
        "brand_conflict": False,
        "identifier_mismatch": False,
        "exact_identifier_match": False,
        "impossible_timeline": False,
    }

    cat_l = (lost.get("category") or "other").lower()
    cat_f = (found.get("category") or "other").lower()
    if not are_categories_compatible(cat_l, cat_f):
        flags["category_conflict"] = True

    # 1. Visual signal
    has_photos_l = bool(lost.get("photos"))
    has_photos_f = bool(found.get("photos"))
    if has_photos_l and has_photos_f:
        if vision_compare_score is not None:
            vis_score = round(max(0.0, min(1.0, vision_compare_score)), 3)
            vis_reason = vision_compare_reason or "Vision comparison across uploaded photos"
        else:
            img_cos = cosine_similarity(lost.get("embedding_image"), found.get("embedding_image"))
            vis_score = round(img_cos if img_cos is not None else 0.55, 3)
            vis_reason = "Image embedding similarity"
        visual_sig = {"score": vis_score, "reason": vis_reason, "available": True}
    else:
        visual_sig = {"score": None, "reason": "Photo missing on one or both reports", "available": False}

    # 2. Text / semantic signal
    emb_cos = cosine_similarity(lost.get("embedding_text"), found.get("embedding_text"))
    norm_emb = emb_cos if emb_cos is not None else 0.45

    attr_scores: list[float] = []
    attr_reasons: list[str] = []

    if cat_l == cat_f:
        attr_scores.append(1.0)
        attr_reasons.append(f"same category ({cat_l})")
    elif are_categories_compatible(cat_l, cat_f):
        attr_scores.append(0.6)
        attr_reasons.append(f"compatible categories ({cat_l}/{cat_f})")
    else:
        attr_scores.append(0.0)
        attr_reasons.append(f"category mismatch ({cat_l} vs {cat_f})")

    c_match, c_conflict = _colors_match(lost.get("color"), found.get("color"))
    if c_match:
        attr_scores.append(1.0)
        attr_reasons.append("matching color")
    elif c_conflict:
        flags["color_conflict"] = True
        attr_scores.append(0.1)
        attr_reasons.append(f"color conflict ({lost.get('color')} vs {found.get('color')})")

    b_l = (lost.get("brand") or "").strip().lower()
    b_f = (found.get("brand") or "").strip().lower()
    if b_l and b_f:
        if b_l == b_f or fuzz.ratio(b_l, b_f) >= 85:
            attr_scores.append(1.0)
            attr_reasons.append(f"matching brand ({lost.get('brand')})")
        else:
            flags["brand_conflict"] = True
            attr_scores.append(0.15)
            attr_reasons.append(f"brand conflict ({lost.get('brand')} vs {found.get('brand')})")

    # Marks + contents overlap (from hidden/full attributes)
    marks_l = " ".join((lost.get("marks") or []) + (lost.get("contents") or [])).strip().lower()
    marks_f = " ".join((found.get("marks") or []) + (found.get("contents") or [])).strip().lower()
    if marks_l and marks_f:
        m_ratio = fuzz.token_set_ratio(marks_l, marks_f) / 100.0
        attr_scores.append(m_ratio)
        if m_ratio >= 0.65:
            attr_reasons.append("marks/contents align")

    # Full description fuzzy similarity boost
    desc_l = f"{lost.get('title', '')} {lost.get('description', '')}".lower()
    desc_f = f"{found.get('title', '')} {found.get('description', '')}".lower()
    desc_sim = fuzz.token_set_ratio(desc_l, desc_f) / 100.0
    attr_scores.append(desc_sim)

    attr_avg = sum(attr_scores) / max(1, len(attr_scores))
    text_score = round(max(0.0, min(1.0, 0.5 * norm_emb + 0.5 * attr_avg)), 3)
    text_sig = {
        "score": text_score,
        "reason": ", ".join(attr_reasons[:3]) or "Semantic text & attribute similarity",
        "available": True,
    }

    # 3. OCR / identifier signal
    ids_l = [str(i.get("value", i) if isinstance(i, dict) else i).strip().upper() for i in (lost.get("identifiers") or []) if i]
    ids_f = [str(i.get("value", i) if isinstance(i, dict) else i).strip().upper() for i in (found.get("identifiers") or []) if i]
    if ids_l and ids_f:
        best_ratio = 0.0
        exact = False
        for il in ids_l:
            for ifd in ids_f:
                if il == ifd:
                    exact = True
                    best_ratio = 1.0
                    break
                r = fuzz.ratio(il, ifd) / 100.0
                if r > best_ratio:
                    best_ratio = r
            if exact:
                break
        if exact:
            flags["exact_identifier_match"] = True
            ocr_sig = {"score": 1.0, "reason": f"Exact identifier match ({ids_l[0]})", "available": True}
        elif best_ratio >= 0.85:
            ocr_sig = {"score": round(best_ratio, 3), "reason": "Close identifier/OCR match", "available": True}
        else:
            flags["identifier_mismatch"] = True
            ocr_sig = {"score": 0.0, "reason": f"Identifier mismatch ({ids_l[0]} vs {ids_f[0]})", "available": True}
    else:
        # Check if one side's identifier appears in the other side's description/marks
        one_side = ids_l or ids_f
        other_text = (desc_f + " " + marks_f) if ids_l else (desc_l + " " + marks_l)
        matched_in_text = any(val.lower() in other_text for val in one_side)
        if one_side and matched_in_text:
            flags["exact_identifier_match"] = True
            ocr_sig = {"score": 0.96, "reason": f"Identifier ({one_side[0]}) confirmed in item text", "available": True}
        else:
            ocr_sig = {"score": None, "reason": "No comparable identifiers on both reports", "available": False}

    # 4. Geo signal (Dijkstra walking distance on campus.json)
    node_l = lost.get("location_node") or ""
    node_f = found.get("location_node") or ""
    dist_m = shortest_walking_distance(node_l, node_f)
    if dist_m is not None:
        geo_score = 1.0 if dist_m == 0 else round(math.exp(-dist_m / 150.0), 3)
        geo_reason = f"Same location ({node_l})" if dist_m == 0 else f"~{int(dist_m)}m walk ({node_l} to {node_f})"
        geo_sig = {"score": geo_score, "reason": geo_reason, "available": True}
    else:
        geo_sig = {"score": None, "reason": "Unknown campus node", "available": False}

    # 5. Temporal signal
    t_from = _ensure_utc(lost.get("time_from"))
    t_to = _ensure_utc(lost.get("time_to")) or t_from
    f_at = _ensure_utc(found.get("found_at"))
    if t_from and f_at:
        if f_at < t_from:
            flags["impossible_timeline"] = True
            temp_sig = {"score": 0.0, "reason": "Found timestamp precedes lost window start", "available": True}
        else:
            ref_to = t_to or t_from
            gap_hours = max(0.0, (f_at - ref_to).total_seconds() / 3600.0)
            temp_score = round(math.exp(-gap_hours / 12.0), 3)
            temp_reason = (
                "Found within lost window"
                if gap_hours == 0
                else f"Found {gap_hours:.1f}h after last-seen window"
            )
            temp_sig = {"score": temp_score, "reason": temp_reason, "available": True}
    else:
        temp_sig = {"score": None, "reason": "Missing timeline window", "available": False}

    # 6. Registry / Tag (not in MVP)
    registry_sig = {"score": None, "reason": "Device/tag registry not connected in MVP", "available": False}

    # 7. Evidence (not in MVP)
    evidence_sig = {"score": None, "reason": "Gate/CCTV presence logs not connected in MVP", "available": False}

    # 8. Prior signal
    prior_val = round(get_prior_probability(cat_l, node_f or node_l), 3)
    prior_sig = {
        "score": prior_val,
        "reason": f"Historical hotspot rate for {cat_l} at {node_f or node_l}",
        "available": True,
    }

    signals = {
        "visual": visual_sig,
        "text": text_sig,
        "ocr": ocr_sig,
        "geo": geo_sig,
        "temporal": temp_sig,
        "registry": registry_sig,
        "evidence": evidence_sig,
        "prior": prior_sig,
    }
    return signals, flags
