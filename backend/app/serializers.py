from typing import Any
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Item, Match, User
from app.schemas import ItemOut


def serialize_item(item: Item, viewer: User | None, db: Session | None = None) -> ItemOut:
    """Serialize an Item while enforcing strict public/hidden profile redaction."""
    is_owner = bool(viewer and item.user_id == viewer.id)
    is_admin = bool(viewer and viewer.role == "admin")
    privileged = is_owner or is_admin

    best_conf: float | None = None
    if db is not None and privileged:
        stmt = select(Match).where(
            (Match.lost_item_id == item.id) | (Match.found_item_id == item.id)
        )
        matches = db.scalars(stmt).all()
        confs = [m.confidence for m in matches if m.confidence is not None and m.state != "rejected"]
        if confs:
            best_conf = max(confs)

    pub = dict(item.public_profile or {})
    if privileged:
        return ItemOut(
            id=item.id,
            type=item.type,
            user_id=item.user_id,
            is_owner=is_owner,
            status=item.status,
            title=item.title,
            category=item.category,
            color=item.color,
            brand=item.brand,
            description=item.description,
            location_node=item.location_node,
            location_text=item.location_text,
            time_from=item.time_from,
            time_to=item.time_to,
            found_at=item.found_at,
            value_tier=item.value_tier,
            public_profile=pub,
            hidden_profile=item.hidden_profile or {},
            identifiers=item.identifiers or [],
            photos=item.photos or [],
            photo_public=item.photo_public,
            sensitive_photo=item.sensitive_photo,
            item_holder=item.item_holder,
            best_match_confidence=best_conf,
            created_at=item.created_at,
            updated_at=item.updated_at,
        )

    if item.type == "found":
        public_title = pub.get("public_title") or f"{(item.color or '').title()} {item.category.replace('_', ' ').title()}".strip()
        public_desc = pub.get("public_description") or (
            f"A {(item.color or 'unclassified').lower()} {item.category.replace('_', ' ')} found near {item.location_node}."
        )
        visible_photos: list[str] = []
        if item.photo_public and not item.sensitive_photo and item.photos:
            visible_photos = [item.photos[0]]
        return ItemOut(
            id=item.id,
            type=item.type,
            user_id=None,
            is_owner=False,
            status=item.status,
            title=public_title,
            category=item.category,
            color=item.color,
            brand=None,
            description=public_desc,
            location_node=item.location_node,
            location_text=None,
            time_from=item.time_from,
            time_to=item.time_to,
            found_at=item.found_at,
            value_tier=item.value_tier,
            public_profile=pub,
            hidden_profile=None,
            identifiers=None,
            photos=visible_photos,
            photo_public=item.photo_public,
            sensitive_photo=item.sensitive_photo,
            item_holder=item.item_holder,
            best_match_confidence=None,
            created_at=item.created_at,
            updated_at=item.updated_at,
        )

    # Public lost listing (never expose hidden_profile or identifiers)
    return ItemOut(
        id=item.id,
        type=item.type,
        user_id=None,
        is_owner=False,
        status=item.status,
        title=item.title,
        category=item.category,
        color=item.color,
        brand=item.brand,
        description=pub.get("public_description") or item.description,
        location_node=item.location_node,
        location_text=item.location_text,
        time_from=item.time_from,
        time_to=item.time_to,
        found_at=item.found_at,
        value_tier=item.value_tier,
        public_profile=pub,
        hidden_profile=None,
        identifiers=None,
        photos=item.photos or [],
        photo_public=item.photo_public,
        sensitive_photo=item.sensitive_photo,
        item_holder=item.item_holder,
        best_match_confidence=None,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def sanitize_match_for_viewer(match: Match, viewer: User | None, db: Session) -> dict[str, Any]:
    """Serialize a Match without leaking the other party's hidden profile."""
    return {
        "id": match.id,
        "lost_item_id": match.lost_item_id,
        "found_item_id": match.found_item_id,
        "claimant_id": match.claimant_id,
        "final_score": match.final_score,
        "confidence": match.confidence,
        "tier": match.tier,
        "state": match.state,
        "signal_vector": match.signal_vector or {},
        "explanation": match.explanation,
        "risk_score": match.risk_score,
        "risk_flags": match.risk_flags or [],
        "decision_rationale": match.decision_rationale,
        "config_version": match.config_version,
        "created_at": match.created_at,
        "updated_at": match.updated_at,
        "lost_item": serialize_item(match.lost_item, viewer, db) if match.lost_item else None,
        "found_item": serialize_item(match.found_item, viewer, db) if match.found_item else None,
    }
