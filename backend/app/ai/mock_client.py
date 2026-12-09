import hashlib
import io
import math
from pathlib import Path
import re
from typing import Any

import httpx
import numpy as np
from PIL import Image
from rapidfuzz import fuzz

from app.ai.prompts import (
    CoordinatorOutput,
    DecisionRationaleOutput,
    IdentifierItem,
    IntakeConfidence,
    IntakeOutput,
    MatcherOutput,
    VerificationGenerateOutput,
    VerificationGradeItem,
    VerificationGradeOutput,
    VerificationQuestionItem,
    VisionCompareOutput,
    VisionDescribeOutput,
)

CATEGORY_KEYWORDS: dict[str, list[str]] = {
    "wallet": ["wallet", "purse", "bifold", "cardholder", "card holder"],
    "earphones": ["earphone", "earphones", "earbud", "earbuds", "airpods", "pods", "tws", "headphone", "buds"],
    "calculator": ["calculator", "casio", "fx-991", "fx991", "scientific"],
    "bag": ["bag", "backpack", "rucksack", "tote", "satchel", "sling"],
    "bottle": ["bottle", "flask", "thermos", "tumbler", "water bottle"],
    "keys": ["key", "keys", "keychain", "fob", "car key", "bike key"],
    "charger": ["charger", "adapter", "power brick", "cable", "type-c", "magsafe"],
    "id_card": ["id card", "student id", "college id", "identity card", "lanyard", "badge"],
    "phone": ["phone", "smartphone", "iphone", "samsung", "oneplus", "pixel", "mobile"],
    "laptop": ["laptop", "macbook", "thinkpad", "notebook pc", "chromebook"],
    "watch": ["watch", "smartwatch", "apple watch", "fitbit", "band"],
    "glasses": ["glasses", "specs", "spectacles", "sunglasses", "eyewear"],
    "clothing": ["hoodie", "jacket", "sweater", "cap", "scarf", "shirt", "coat"],
    "book": ["book", "textbook", "notebook", "diary", "journal", "novel"],
    "stationery": ["pen", "pencil", "pouch", "geometry box", "marker", "stylus"],
    "umbrella": ["umbrella", "parasol"],
}

COLOR_WORDS = {
    "black", "navy", "blue", "dark blue", "red", "white", "grey", "gray", "silver",
    "brown", "tan", "green", "yellow", "orange", "pink", "purple", "gold", "maroon", "beige",
}

COLOR_ALIASES = {
    "dark blue": "navy",
    "gray": "grey",
}

BRAND_WORDS = [
    "fastrack", "boat", "casio", "hp", "dell", "lenovo", "apple", "samsung", "oneplus",
    "sony", "jbl", "nike", "adidas", "puma", "wildcraft", "skybags", "hyundai", "honda",
    "milton", "cello", "titan", "fossil", "logitech", "anker", "realme", "xiaomi",
]

MATERIAL_WORDS = ["leather", "steel", "stainless steel", "plastic", "metal", "fabric", "canvas", "cotton", "silicone", "nylon"]

HIGH_VALUE_CATS = {"laptop", "phone", "id_card", "keys", "calculator"}
LOW_VALUE_CATS = {"bottle", "stationery", "umbrella", "clothing"}


def _normalize_color(raw: str | None) -> str | None:
    if not raw:
        return None
    low = raw.strip().lower()
    return COLOR_ALIASES.get(low, low)


def _detect_category(text: str, explicit: str | None = None) -> str:
    if explicit and explicit in CATEGORY_KEYWORDS:
        return explicit
    low = text.lower()
    for cat, kws in CATEGORY_KEYWORDS.items():
        if any(kw in low for kw in kws):
            return cat
    return "other"


def _extract_identifiers(text: str) -> list[IdentifierItem]:
    found: list[IdentifierItem] = []
    seen: set[str] = set()
    # Roll numbers / ID patterns e.g. 252U1R1042 or AU2026-102
    for m in re.findall(r"\b(?:[0-9]{2,4}[A-Za-z]{1,3}[0-9A-Za-z\-]{2,8}|AU[0-9]{4,8})\b", text):
        if m not in seen:
            seen.add(m)
            found.append(IdentifierItem(kind="id_no", value=m.upper()))
    # Quoted engraved/printed names e.g. "RAVI" or engraved RAVI
    for m in re.findall(r'(?:engraved|printed|initials?|name)\s*(?:is|:)?\s*["\']?([A-Za-z][A-Za-z\s\.]{1,24})["\']?', text, re.I):
        val = m.strip().strip('"').strip("'")
        if val and val.lower() not in {"on", "the", "back", "side", "inside"} and val not in seen:
            seen.add(val)
            found.append(IdentifierItem(kind="name", value=val.upper()))
    for m in re.findall(r'["\']([A-Z0-9\-\.]{3,20})["\']', text):
        if m not in seen:
            seen.add(m)
            found.append(IdentifierItem(kind="name", value=m))
    # Serial numbers like SN-12345 or serial 88421
    for m in re.findall(r'(?:serial|imei|s/n)\s*(?:no\.?|#|:)?\s*([A-Za-z0-9\-]{4,20})', text, re.I):
        if m not in seen:
            seen.add(m)
            found.append(IdentifierItem(kind="serial", value=m.upper()))
    return found


def mock_intake(report_text: str, form_fields: dict[str, Any]) -> IntakeOutput:
    combined = " ".join(
        str(x)
        for x in [
            form_fields.get("title", ""),
            form_fields.get("description", ""),
            form_fields.get("marks_text", ""),
            form_fields.get("contents_text", ""),
            form_fields.get("identifiers_text", ""),
            report_text,
        ]
        if x
    )
    low = combined.lower()

    cat = _detect_category(combined, form_fields.get("category"))
    color = _normalize_color(form_fields.get("color"))
    if not color:
        for cw in sorted(COLOR_WORDS, key=len, reverse=True):
            if re.search(rf"\b{re.escape(cw)}\b", low):
                color = _normalize_color(cw)
                break

    brand = form_fields.get("brand") or None
    if not brand:
        for bw in BRAND_WORDS:
            if re.search(rf"\b{re.escape(bw)}\b", low):
                brand = bw.upper() if bw in {"hp", "jbl"} else bw.capitalize()
                if bw == "boat":
                    brand = "boAt"
                break

    material = None
    for mw in MATERIAL_WORDS:
        if mw in low:
            material = mw
            break

    marks = list(form_fields.get("marks") or [])
    for phrase in [
        "scratch near zip",
        "scratches near zip",
        "blue sticker",
        "red zipper pull",
        "initials scratched on back",
        "cracked corner",
        "small dent",
    ]:
        if phrase in low and phrase not in [m.lower() for m in marks]:
            marks.append(phrase)

    contents = list(form_fields.get("contents") or [])
    for item_kw in ["college id", "college id card", "id card", "metro card", "charger", "cash", "pen drive", "earphones"]:
        if item_kw in low and item_kw not in [c.lower() for c in contents]:
            contents.append(item_kw)

    identifiers = _extract_identifiers(combined)
    for raw_id in form_fields.get("identifiers") or []:
        if isinstance(raw_id, dict) and raw_id.get("value"):
            identifiers.append(IdentifierItem(kind=raw_id.get("kind", "other"), value=str(raw_id["value"])))
        elif isinstance(raw_id, str) and raw_id.strip():
            identifiers.append(IdentifierItem(kind="other", value=raw_id.strip()))

    # Deduplicate identifiers
    dedup_ids: list[IdentifierItem] = []
    seen_vals: set[str] = set()
    for ident in identifiers:
        key = ident.value.strip().upper()
        if key and key not in seen_vals:
            seen_vals.add(key)
            dedup_ids.append(ident)

    value_tier = "high" if cat in HIGH_VALUE_CATS else ("low" if cat in LOW_VALUE_CATS else "medium")
    if "cash" in low or "id card" in low:
        value_tier = "high" if cat in {"id_card", "laptop", "phone"} else value_tier

    subcategory = "bifold" if "bifold" in low else ("scientific" if "scientific" in low or "fx-991" in low else None)
    clean_desc = (form_fields.get("description") or report_text).strip()
    if len(clean_desc) > 260:
        clean_desc = clean_desc[:257] + "..."

    return IntakeOutput(
        category=cat,  # type: ignore[arg-type]
        subcategory=subcategory,
        brand=brand,
        color=color,
        material=material,
        size="small" if cat in {"wallet", "earphones", "keys", "watch"} else "medium",
        marks=marks,
        contents=contents,
        identifiers=dedup_ids,
        clean_description=clean_desc,
        value_tier=value_tier,  # type: ignore[arg-type]
        confidence=IntakeConfidence(
            category=0.94,
            color=0.88 if color else 0.3,
            brand=0.85 if brand else 0.2,
            overall=0.9,
        ),
    )


def mock_embed_text(text: str, dims: int = 128) -> list[float]:
    """Deterministic L2-normalized semantic bag-of-tokens + trigram embedding."""
    vec = np.zeros(dims, dtype=np.float64)
    tokens = re.findall(r"[a-z0-9]+", text.lower())
    # Expand common campus synonyms so semantic search links related descriptions
    synonyms = {
        "earbuds": "earphones",
        "buds": "earphones",
        "airpods": "earphones",
        "specs": "glasses",
        "rucksack": "bag",
        "backpack": "bag",
        "navy": "blue",
        "dark": "black",
        "bifold": "wallet",
        "scientific": "calculator",
        "fx991ex": "calculator",
        "adapter": "charger",
    }
    expanded = []
    for tok in tokens:
        expanded.append(tok)
        if tok in synonyms:
            expanded.append(synonyms[tok])

    for tok in expanded:
        h = int(hashlib.sha256(tok.encode("utf-8")).hexdigest()[:8], 16)
        vec[h % dims] += 1.0
        if len(tok) >= 3:
            for i in range(len(tok) - 2):
                tri = tok[i : i + 3]
                th = int(hashlib.md5(tri.encode("utf-8")).hexdigest()[:8], 16)
                vec[th % dims] += 0.35

    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec = vec / norm
    return [round(float(x), 6) for x in vec]


def mock_embed_image(photo_paths: list[str], context_hint: str = "", dims: int = 64) -> list[float] | None:
    """Compute a deterministic image vector from Pillow pixel color stats + structural hint."""
    if not photo_paths:
        return None
    vec = np.zeros(dims, dtype=np.float64)
    for rel_path in photo_paths[:2]:
        try:
            src: Any = None
            if rel_path.startswith("http://") or rel_path.startswith("https://"):
                resp = httpx.get(rel_path, timeout=8.0)
                if resp.status_code == 200:
                    src = io.BytesIO(resp.content)
            else:
                clean = rel_path.lstrip("/")
                p = Path(clean)
                if not p.exists():
                    p = Path(__file__).resolve().parent.parent.parent / clean
                if p.exists():
                    src = p
            if src is not None:
                with Image.open(src) as img:
                    small = img.convert("RGB").resize((16, 16))
                    arr = np.asarray(small, dtype=np.float64) / 255.0
                    center = arr[4:12, 4:12, :]
                    mean_rgb = center.mean(axis=(0, 1))
                    std_rgb = center.std(axis=(0, 1))
                    vec[0:3] += mean_rgb
                    vec[3:6] += std_rgb
                    lum = arr.mean(axis=2).flatten()[:32]
                    vec[6:38] += lum * 0.25
        except Exception:
            pass
    if context_hint:
        hint_vec = mock_embed_text(context_hint, dims=26)
        vec[38:64] += np.array(hint_vec[:26]) * 0.8
    norm = float(np.linalg.norm(vec))
    if norm > 0:
        vec = vec / norm
    return [round(float(x), 6) for x in vec]


def mock_vision_describe(photo_paths: list[str], hint_text: str = "") -> VisionDescribeOutput:
    low = f"{' '.join(photo_paths)} {hint_text}".lower()
    cat = _detect_category(low)
    color = None
    for cw in sorted(COLOR_WORDS, key=len, reverse=True):
        if cw in low:
            color = _normalize_color(cw)
            break
    brand = None
    for bw in BRAND_WORDS:
        if bw in low:
            brand = "boAt" if bw == "boat" else (bw.upper() if bw in {"hp", "jbl"} else bw.capitalize())
            break
    sensitive = any(k in low for k in ["id card", "id_card", "bank card", "aadhaar", "passport", "license", "face"])
    identifiers = _extract_identifiers(hint_text)
    ocr_text = [i.value for i in identifiers]
    marks = []
    if "scratch" in low:
        marks.append("visible scratch mark")
    if "sticker" in low:
        marks.append("decorative sticker")
    if "zipper" in low:
        marks.append("distinctive zipper pull")

    return VisionDescribeOutput(
        category=cat,  # type: ignore[arg-type]
        brand=brand,
        color=color,
        material="leather" if cat == "wallet" else None,
        marks=marks,
        contents_visible=[],
        ocr_text=ocr_text,
        identifiers=identifiers,
        visual_description=f"Clear photo showing a {color or ''} {brand or ''} {cat.replace('_', ' ')}.".replace("  ", " ").strip(),
        sensitive=sensitive,
        photo_quality="good",
        quality_issues=[],
    )


def mock_vision_compare(
    photos_a: list[str],
    photos_b: list[str],
    profile_a: dict[str, Any],
    profile_b: dict[str, Any],
) -> VisionCompareOutput:
    cat_a = (profile_a.get("category") or "").lower()
    cat_b = (profile_b.get("category") or "").lower()
    col_a = _normalize_color(profile_a.get("color"))
    col_b = _normalize_color(profile_b.get("color"))
    brand_a = (profile_a.get("brand") or "").lower()
    brand_b = (profile_b.get("brand") or "").lower()

    matching: list[str] = []
    conflicting: list[str] = []
    score = 0.45

    if cat_a and cat_b:
        if cat_a == cat_b:
            score += 0.25
            matching.append(f"Same item silhouette ({cat_a})")
        else:
            score -= 0.30
            conflicting.append(f"Different item type ({cat_a} vs {cat_b})")

    if col_a and col_b:
        if col_a == col_b or {col_a, col_b} <= {"navy", "blue"}:
            score += 0.16
            matching.append(f"Matching {col_a} color tone")
        else:
            score -= 0.25
            conflicting.append(f"Color mismatch ({col_a} vs {col_b})")

    if brand_a and brand_b:
        if brand_a == brand_b:
            score += 0.10
            matching.append(f"Matching {brand_a} branding")
        else:
            score -= 0.15
            conflicting.append(f"Brand mismatch ({brand_a} vs {brand_b})")

    marks_a = " ".join(profile_a.get("marks") or []).lower()
    marks_b = " ".join(profile_b.get("marks") or []).lower()
    if marks_a and marks_b and fuzz.token_set_ratio(marks_a, marks_b) >= 65:
        score += 0.08
        matching.append("Consistent surface marks/wear")

    # Blend image vector similarity if files exist
    va = mock_embed_image(photos_a, f"{cat_a} {col_a or ''}")
    vb = mock_embed_image(photos_b, f"{cat_b} {col_b or ''}")
    if va and vb:
        cos = float(np.dot(np.array(va), np.array(vb)))
        sim = max(0.0, min(1.0, (cos + 1) / 2 if cos < 0 else cos))
        score = 0.72 * score + 0.28 * sim
        if sim >= 0.96 and (not cat_a or not cat_b or cat_a == cat_b):
            score = max(score, 0.92)
            matching.append("Near-identical image appearance")

    return VisionCompareOutput(
        same_item_likelihood=round(max(0.05, min(0.96, score)), 3),
        matching_features=matching or ["Comparable overall geometry"],
        conflicting_features=conflicting,
    )


def mock_matcher_explain(
    lost_profile: dict[str, Any],
    found_profile: dict[str, Any],
    signals: dict[str, dict[str, Any]],
    final_score: float,
) -> MatcherOutput:
    strengths: list[str] = []
    conflicts: list[str] = []
    for sig_name, payload in signals.items():
        if not payload.get("available") or payload.get("score") is None:
            continue
        sc = float(payload["score"])
        reason = payload.get("reason", "")
        if sc >= 0.70:
            strengths.append(f"{sig_name.upper()}: {reason}")
        elif sc < 0.45:
            conflicts.append(f"{sig_name.upper()}: {reason}")

    cat = lost_profile.get("category", "item").replace("_", " ")
    pct = int(round(final_score * 100))
    if strengths:
        top_reasons = "; ".join(strengths[:2])
        summary = f"Strong {pct}% candidate match for this {cat} based on {top_reasons.lower()}."
    else:
        summary = f"Candidate {pct}% match for this {cat} across available campus signals."

    if len(summary) > 220:
        summary = summary[:217] + "..."

    return MatcherOutput(
        summary=summary,
        strengths=strengths[:4],
        conflicts=conflicts[:3],
        follow_up_suggestion="Complete ownership verification questions to unlock Security Desk handover.",
    )


def mock_verification_generate(
    hidden_profile: dict[str, Any],
    public_profile: dict[str, Any],
) -> VerificationGenerateOutput:
    questions: list[VerificationQuestionItem] = []
    contents = [str(c) for c in (hidden_profile.get("contents") or []) if c]
    marks = [str(m) for m in (hidden_profile.get("marks") or []) if m]
    identifiers = hidden_profile.get("identifiers") or []
    brand = hidden_profile.get("brand")

    if contents:
        questions.append(
            VerificationQuestionItem(
                id="q_content",
                type="content",
                question="What specific item(s) or cards are stored inside or carried along with it?",
                expected_answer=", ".join(contents),
                is_decoy=False,
            )
        )
    if marks:
        questions.append(
            VerificationQuestionItem(
                id="q_appearance",
                type="appearance",
                question="Describe any distinguishing mark, scratch, sticker, or zipper detail on the item.",
                expected_answer=", ".join(marks),
                is_decoy=False,
            )
        )
    if identifiers:
        id_vals = [str(i.get("value", i) if isinstance(i, dict) else i) for i in identifiers]
        questions.append(
            VerificationQuestionItem(
                id="q_identifier",
                type="identifier",
                question="What name, initials, roll number, or serial text is printed or engraved on the item?",
                expected_answer=", ".join(id_vals),
                is_decoy=False,
            )
        )
    if brand and len(questions) < 3:
        questions.append(
            VerificationQuestionItem(
                id="q_brand",
                type="appearance",
                question="What is the exact brand or model printed on the item?",
                expected_answer=str(brand),
                is_decoy=False,
            )
        )

    # Ensure at least 3 real questions (or 2+ if limited hidden fields)
    if len(questions) < 2:
        color = public_profile.get("color") or "dark"
        questions.append(
            VerificationQuestionItem(
                id="q_detail",
                type="appearance",
                question="Mention any unique wear, inner pocket detail, or accessory attached to your item.",
                expected_answer=f"{brand or ''} {color} standard wear".strip(),
                is_decoy=False,
            )
        )

    # 1 plausible decoy question NOT present in the hidden profile
    all_hidden_text = " ".join(contents + marks + ([str(brand)] if brand else [])).lower()
    decoy_candidates = [
        ("Does it have a neon green reflective keychain clipped to the side?", "no neon green keychain"),
        ("Is there a bright yellow smiley-face patch sewn onto the front?", "no yellow smiley patch"),
        ("Does it contain a metallic silver USB thumb drive taped inside?", "no silver USB drive"),
    ]
    chosen_decoy = decoy_candidates[0]
    for q_text, exp in decoy_candidates:
        key_word = exp.split()[1]
        if key_word not in all_hidden_text:
            chosen_decoy = (q_text, exp)
            break

    questions.append(
        VerificationQuestionItem(
            id="q_decoy",
            type="decoy",
            question=chosen_decoy[0],
            expected_answer=chosen_decoy[1],
            is_decoy=True,
        )
    )
    return VerificationGenerateOutput(questions=questions[:4])


def mock_verification_grade(
    questions: list[dict[str, Any]],
    answers: dict[str, str],
) -> VerificationGradeOutput:
    grades: list[VerificationGradeItem] = []
    negation_words = {"no", "none", "nope", "nothing", "not", "never", "neither", "doesn't", "doesnt", "dont", "don't"}
    affirm_words = {"yes", "yeah", "yep", "yup", "sure", "definitely", "it does", "has"}

    for q in questions:
        qid = q["id"]
        ans = (answers.get(qid) or "").strip()
        ans_low = ans.lower()
        is_decoy = bool(q.get("is_decoy"))
        expected = str(q.get("expected_answer") or "").lower()

        if is_decoy:
            tokens = set(re.findall(r"[a-z0-9']+", ans_low))
            if not ans:
                grades.append(VerificationGradeItem(id=qid, score=0.0, note="No answer provided for decoy check."))
            elif tokens & negation_words and not (tokens & {"yes", "yeah", "yep"}):
                grades.append(VerificationGradeItem(id=qid, score=1.0, note="Correctly rejected non-existent detail."))
            elif tokens & affirm_words:
                grades.append(VerificationGradeItem(id=qid, score=0.0, note="Falsely affirmed decoy detail."))
            else:
                grades.append(VerificationGradeItem(id=qid, score=0.0, note="Did not reject decoy detail."))
            continue

        if not ans:
            grades.append(VerificationGradeItem(id=qid, score=0.0, note="No answer provided."))
            continue

        # Semantic / fuzzy overlap
        exp_tokens = [t for t in re.findall(r"[a-z0-9]+", expected) if len(t) > 1]
        ans_tokens = set(re.findall(r"[a-z0-9]+", ans_low))
        fuzzy = fuzz.token_set_ratio(expected, ans_low)
        overlap = sum(1 for t in exp_tokens if t in ans_tokens) / max(1, len(exp_tokens))

        if fuzzy >= 72 or overlap >= 0.55:
            grades.append(VerificationGradeItem(id=qid, score=1.0, note="Matches hidden profile detail."))
        elif fuzzy >= 45 or overlap >= 0.25:
            grades.append(VerificationGradeItem(id=qid, score=0.5, note="Partially matches hidden profile detail."))
        else:
            grades.append(VerificationGradeItem(id=qid, score=0.0, note="Does not match hidden profile detail."))

    return VerificationGradeOutput(grades=grades)


def mock_decision_rationale(state: str, tier: str, final_score: float | None, risk_score: float, value_tier: str) -> DecisionRationaleOutput:
    score_str = f"{final_score:.2f}" if final_score is not None else "manual claim"
    return DecisionRationaleOutput(
        rationale=f"Routed to {state} (Tier {tier}, score={score_str}, risk={risk_score:.2f}, value={value_tier})."
    )


def mock_coordinator(state: str, item_title: str, location: str) -> CoordinatorOutput:
    return CoordinatorOutput(
        owner_message=f"Update on your report ({item_title}): current match status is '{state}'. Open the match page to continue.",
        finder_message=f"Someone may be the verified owner of the {item_title} you reported near {location}. No personal contact info has been shared.",
        handover_instructions="Bring your student/staff ID card to the Security Desk during your chosen pickup slot and present your QR code + 6-digit OTP.",
        suggested_slots=[
            "Today, 4:00 PM – 5:00 PM",
            "Tomorrow, 10:30 AM – 11:30 AM",
            "Tomorrow, 2:00 PM – 3:00 PM",
        ],
    )
