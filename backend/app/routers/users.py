from fastapi import APIRouter, Depends, File, HTTPException, Response, UploadFile, status
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.audit import write_audit_log
from app.db import get_db
from app.deps import get_current_user
from app.models import Item, User
from app.schemas import PasswordChangeRequest, UserPublic, UserUpdateRequest
from app.security import clear_auth_cookie, hash_password, verify_password
from app.storage import save_validated_image

router = APIRouter(prefix="/api/users", tags=["users"])


@router.patch("/me", response_model=UserPublic)
def update_me(
    payload: UserUpdateRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    updates = payload.model_dump(exclude_unset=True)
    before = {k: getattr(current_user, k) for k in updates}
    for key, value in updates.items():
        setattr(current_user, key, value.strip() if isinstance(value, str) else value)
    write_audit_log(
        db,
        entity="user",
        entity_id=current_user.id,
        actor=current_user.id,
        action="user.update",
        before=before,
        after=updates,
    )
    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/me/avatar", response_model=UserPublic)
async def upload_avatar(
    file: UploadFile = File(...),
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> User:
    avatar_url = await save_validated_image(file, subdir="avatars")
    current_user.avatar_url = avatar_url
    write_audit_log(
        db,
        entity="user",
        entity_id=current_user.id,
        actor=current_user.id,
        action="user.avatar_updated",
        after={"avatar_url": avatar_url},
    )
    db.commit()
    db.refresh(current_user)
    return current_user


@router.post("/me/password")
def change_password(
    payload: PasswordChangeRequest,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    if not verify_password(payload.current_password, current_user.password_hash):
        raise HTTPException(
            status_code=status.HTTP_400_BAD_REQUEST,
            detail={
                "error": {
                    "code": "WRONG_PASSWORD",
                    "message": "Current password is incorrect.",
                }
            },
        )
    current_user.password_hash = hash_password(payload.new_password)
    write_audit_log(
        db,
        entity="user",
        entity_id=current_user.id,
        actor=current_user.id,
        action="user.password_changed",
    )
    db.commit()
    return {"ok": True}


@router.delete("/me")
def delete_my_account(
    response: Response,
    current_user: User = Depends(get_current_user),
    db: Session = Depends(get_db),
) -> dict[str, bool]:
    """Anonymize reports and remove personal data per privacy policy."""
    user_items = db.scalars(select(Item).where(Item.user_id == current_user.id)).all()
    for item in user_items:
        item.user_id = None
        item.identifiers = []
        if item.hidden_profile and "identifiers" in item.hidden_profile:
            hp = dict(item.hidden_profile)
            hp["identifiers"] = []
            item.hidden_profile = hp

    user_id = current_user.id
    current_user.name = "Deleted User"
    current_user.email = f"deleted-{user_id}@anonymized.local"
    current_user.reg_no = None
    current_user.department = None
    current_user.phone = None
    current_user.avatar_url = None
    current_user.bio = None
    current_user.notif_inapp = False
    current_user.notif_email = False
    current_user.is_deleted = True

    write_audit_log(
        db,
        entity="user",
        entity_id=user_id,
        actor=user_id,
        action="user.deleted_and_anonymized",
        reason="User requested account deletion",
    )
    db.commit()
    clear_auth_cookie(response)
    return {"ok": True}
