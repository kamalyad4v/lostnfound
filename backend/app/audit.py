from datetime import datetime, timezone
from pathlib import Path
from typing import Any
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import AuditLog, Notification, User
from app.storage import ensure_outbox_dir

settings = get_settings()


def write_audit_log(
    db: Session,
    entity: str,
    entity_id: str,
    actor: str,
    action: str,
    before: dict[str, Any] | None = None,
    after: dict[str, Any] | None = None,
    reason: str | None = None,
) -> AuditLog:
    entry = AuditLog(
        entity=entity,
        entity_id=entity_id,
        actor=actor,
        action=action,
        before=before,
        after=after,
        reason=reason,
    )
    db.add(entry)
    return entry


def create_notification(
    db: Session,
    user_id: str,
    notif_type: str,
    title: str,
    body: str,
    link: str | None = None,
) -> Notification | None:
    """Create an in-app notification and write an email-stub file if enabled."""
    user = db.get(User, user_id)
    if not user or user.is_deleted:
        return None

    notif = None
    if user.notif_inapp:
        notif = Notification(
            user_id=user_id,
            type=notif_type,
            title=title,
            body=body,
            link=link,
        )
        db.add(notif)

    if user.notif_email:
        try:
            outbox = ensure_outbox_dir()
            ts = datetime.now(timezone.utc).strftime("%Y%m%dT%H%M%SZ")
            safe_email = user.email.replace("@", "_at_").replace(".", "_")
            fname = Path(outbox) / f"{ts}_{safe_email}_{notif_type}.txt"
            fname.write_text(
                f"To: {user.email}\n"
                f"Subject: [{settings.BRAND_NAME}] {title}\n"
                f"Link: {link or '/'}\n\n"
                f"{body}\n",
                encoding="utf-8",
            )
        except Exception:
            pass

    return notif
