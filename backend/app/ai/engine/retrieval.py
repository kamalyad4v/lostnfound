from datetime import timezone
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.ai.engine.signals import are_categories_compatible, cosine_similarity
from app.models import Item


def retrieve_top_candidates(db: Session, source_item: Item, limit: int = 20) -> list[Item]:
    """Stage-1 cheap retrieval: hard filters + text/image embedding cosine ranking -> Top-20."""
    opposite_type = "found" if source_item.type == "lost" else "lost"
    stmt = select(Item).where(
        Item.type == opposite_type,
        Item.status.in_(["open", "matched"]),
    )
    pool = db.scalars(stmt).all()

    scored: list[tuple[float, Item]] = []
    for cand in pool:
        if cand.id == source_item.id:
            continue
        if not are_categories_compatible(source_item.category, cand.category):
            continue

        # Timeline hard filter: found_at cannot precede lost time_from
        lost_item = source_item if source_item.type == "lost" else cand
        found_item = cand if source_item.type == "lost" else source_item
        if lost_item.time_from and found_item.found_at:
            lf = lost_item.time_from if lost_item.time_from.tzinfo else lost_item.time_from.replace(tzinfo=timezone.utc)
            ff = found_item.found_at if found_item.found_at.tzinfo else found_item.found_at.replace(tzinfo=timezone.utc)
            if ff < lf:
                continue

        text_sim = cosine_similarity(source_item.embedding_text, cand.embedding_text) or 0.0
        img_sim = cosine_similarity(source_item.embedding_image, cand.embedding_image)
        rank_score = (0.7 * text_sim + 0.3 * img_sim) if img_sim is not None else text_sim
        if source_item.category == cand.category:
            rank_score += 0.15
        scored.append((rank_score, cand))

    scored.sort(key=lambda x: x[0], reverse=True)
    return [item for _, item in scored[:limit]]
