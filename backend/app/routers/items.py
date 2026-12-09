import json
from datetime import datetime
from typing import Any

from fastapi import (
    APIRouter,
    BackgroundTasks,
    Depends,
    File,
    Form,
    HTTPException,
    Query,
    Request,
    UploadFile,
    status,
)
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.ai.pipeline import execute_pipeline_for_item
from app.audit import write_audit_log
from app.db import get_db
from app.deps import get_current_user, get_optional_user
from app.models import Item, User
from app.schemas import ItemOut, ItemUpdateRequest
from app.security import rate_limiter
from app.serializers import serialize_item
from app.storage import MAX_FILES_PER_ITEM, save_validated_image

router = APIRouter(prefix="/api/items", tags=["items"])


def _parse_dt(val: str | None) -> datetime | None:
    if not val or not val.strip():
        return None
    clean = val.strip()
    if clean.endswith("Z"):
        clean = clean[:-1] + "+00:00"
    return datetime.fromisoformat(clean)


def _parse_list_field(raw: str | None) -> list[str]:
    if not raw or not raw.strip():
        return []
    txt = raw.strip()
    if txt.startswith("["):
        try:
            loaded = json.loads(txt)
            if isinstance(loaded, list):
                return [str(x).strip() for x in loaded if str(x).strip()]
        except Exception:
            pass
    return [x.strip() for x in txt.split(",") if x.strip()]


def _parse_identifiers_field(raw: str | None) -> list[dict[str, Any]]:
    if not raw or not raw.strip():
        return []
    txt = raw.strip()
    if txt.startswith("["):
        try:
            loaded = json.loads(txt)
            if isinstance(loaded, list):
                out: list[dict[str, Any]] = []
                for entry in loaded:
                    if isinstance(entry, dict) and entry.get("value"):
                        out.append({"kind": entry.get("kind", "other"), "value": str(entry["value"]).strip()})
                    elif isinstance(entry, str) and entry.strip():
                        out.append({"kind": "other", "value": entry.strip()})
                return out
        except Exception:
            pass
    return [{"kind": "other", "value": x.strip()} for x in txt.split(",") if x.strip()]


@router.post("")
async def create_item(
    background_tasks: BackgroundTasks,
    request: Request,
    type: str = Form(...),
    title: str = Form(...),
    category: str = Form("other"),
    color: str | None = Form(None),
    brand: str | None = Form(None),
    description: str = Form(...),
    location_node: str = Form(...),
    location_text: str | None = Form(None),
    time_from: str | None = Form(None),
    time_to: str | None = Form(None),
    found_at: str | None = Form(None),
    marks: str | None = Form(None),
    contents: str | None = Form(None),
    identifiers: str | None = Form(None),
    photo_public: bool = Form(True),
    item_holder: str | None = Form(None),
    photos: list[UploadFile] = File(default=[]),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, str]:
    rate_limiter.check(f"item:create:{current_user.id}", limit=10, window_seconds=3600)

    if type not in {"lost", "found"}:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "INVALID_TYPE", "message": "type must be 'lost' or 'found'."}},
        )

    valid_files = [f for f in photos if f and f.filename]
    if len(valid_files) > MAX_FILES_PER_ITEM:
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={"error": {"code": "TOO_MANY_FILES", "message": f"Maximum {MAX_FILES_PER_ITEM} photos allowed."}},
        )

    saved_paths: list[str] = []
    for f in valid_files:
        saved_paths.append(await save_validated_image(f, subdir="items"))

    marks_list = _parse_list_field(marks)
    contents_list = _parse_list_field(contents)
    ident_list = _parse_identifiers_field(identifiers)

    item = Item(
        type=type,
        user_id=current_user.id,
        status="processing",
        title=title.strip(),
        category=category.strip().lower(),
        color=color.strip().lower() if color else None,
        brand=brand.strip() if brand else None,
        description=description.strip(),
        location_node=location_node.strip(),
        location_text=location_text.strip() if location_text else None,
        time_from=_parse_dt(time_from),
        time_to=_parse_dt(time_to),
        found_at=_parse_dt(found_at),
        public_profile={
            "category": category.strip().lower(),
            "color": color.strip().lower() if color else None,
            "location_node": location_node.strip(),
            "public_title": f"{(color or '').title()} {category.replace('_', ' ').title()}".strip(),
            "public_description": f"A {(color or 'campus').lower()} {category.replace('_', ' ')} reported near {location_node.strip()}.",
        },
        hidden_profile={
            "brand": brand.strip() if brand else None,
            "marks": marks_list,
            "contents": contents_list,
            "identifiers": ident_list,
        },
        identifiers=ident_list,
        photos=saved_paths,
        photo_public=photo_public,
        sensitive_photo=category.strip().lower() == "id_card",
        item_holder=item_holder if type == "found" else None,
    )
    db.add(item)
    db.flush()
    write_audit_log(
        db,
        entity="item",
        entity_id=item.id,
        actor=current_user.id,
        action="item.created",
        after={"type": item.type, "category": item.category, "location_node": item.location_node},
    )
    db.commit()
    db.refresh(item)

    background_tasks.add_task(execute_pipeline_for_item, item.id, emit_trace=True)
    return {"report_id": item.id}


@router.get("/mine", response_model=list[ItemOut])
def get_my_items(
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> list[ItemOut]:
    stmt = (
        select(Item)
        .where(Item.user_id == current_user.id)
        .order_by(desc(Item.created_at))
    )
    items = db.scalars(stmt).all()
    return [serialize_item(it, current_user, db) for it in items]


@router.get("")
def list_items(
    type: str | None = Query(default=None),
    q: str | None = Query(default=None),
    category: str | None = Query(default=None),
    location: str | None = Query(default=None),
    status_filter: str | None = Query(default=None, alias="status"),
    from_dt: str | None = Query(default=None, alias="from"),
    to_dt: str | None = Query(default=None, alias="to"),
    page: int = Query(default=1, ge=1),
    page_size: int = Query(default=12, ge=1, le=50),
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> dict[str, Any]:
    stmt = select(Item)
    if type in {"lost", "found"}:
        stmt = stmt.where(Item.type == type)
    if category and category != "all":
        stmt = stmt.where(Item.category == category.lower())
    if location and location != "all":
        stmt = stmt.where(Item.location_node == location)
    if status_filter and status_filter != "all":
        stmt = stmt.where(Item.status == status_filter)
    else:
        stmt = stmt.where(Item.status != "processing")

    if from_dt:
        parsed_from = _parse_dt(from_dt)
        if parsed_from:
            stmt = stmt.where(Item.created_at >= parsed_from)
    if to_dt:
        parsed_to = _parse_dt(to_dt)
        if parsed_to:
            stmt = stmt.where(Item.created_at <= parsed_to)

    if q and q.strip():
        term = f"%{q.strip()}%"
        # Never search hidden fields on found items unless viewer is admin
        if type == "found" and not (viewer and viewer.role == "admin"):
            stmt = stmt.where(
                or_(
                    Item.category.ilike(term),
                    Item.color.ilike(term),
                    Item.location_node.ilike(term),
                )
            )
        else:
            stmt = stmt.where(
                or_(
                    Item.title.ilike(term),
                    Item.description.ilike(term),
                    Item.category.ilike(term),
                    Item.color.ilike(term),
                    Item.brand.ilike(term),
                    Item.location_node.ilike(term),
                )
            )

    stmt = stmt.order_by(desc(Item.created_at))
    all_rows = list(db.scalars(stmt).all())
    total = len(all_rows)
    start = (page - 1) * page_size
    sliced = all_rows[start : start + page_size]

    return {
        "items": [serialize_item(it, viewer, db) for it in sliced],
        "total": total,
        "page": page,
        "page_size": page_size,
    }


@router.get("/{item_id}", response_model=ItemOut)
def get_item(
    item_id: str,
    viewer: User | None = Depends(get_optional_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "ITEM_NOT_FOUND", "message": "Item not found."}},
        )
    return serialize_item(item, viewer, db)


@router.patch("/{item_id}", response_model=ItemOut)
def update_item(
    item_id: str,
    payload: ItemUpdateRequest,
    background_tasks: BackgroundTasks,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "ITEM_NOT_FOUND", "message": "Item not found."}},
        )
    if item.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Not authorized to edit this item."}},
        )
    updates = payload.model_dump(exclude_unset=True)
    before = {k: getattr(item, k) for k in updates}
    for k, v in updates.items():
        setattr(item, k, v.strip() if isinstance(v, str) else v)
    write_audit_log(
        db,
        entity="item",
        entity_id=item.id,
        actor=current_user.id,
        action="item.updated",
        before=before,
        after=updates,
    )
    db.commit()
    db.refresh(item)
    background_tasks.add_task(execute_pipeline_for_item, item.id, emit_trace=False)
    return serialize_item(item, current_user, db)


@router.post("/{item_id}/close", response_model=ItemOut)
def close_item(
    item_id: str,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> ItemOut:
    item = db.get(Item, item_id)
    if not item:
        raise HTTPException(
            status_code=status.HTTP_404_NOT_FOUND,
            detail={"error": {"code": "ITEM_NOT_FOUND", "message": "Item not found."}},
        )
    if item.user_id != current_user.id and current_user.role != "admin":
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail={"error": {"code": "FORBIDDEN", "message": "Not authorized to close this item."}},
        )
    prev = item.status
    item.status = "closed"
    write_audit_log(
        db,
        entity="item",
        entity_id=item.id,
        actor=current_user.id,
        action="item.closed",
        before={"status": prev},
        after={"status": "closed"},
        reason="Marked as recovered",
    )
    db.commit()
    db.refresh(item)
    return serialize_item(item, current_user, db)
