from fastapi import HTTPException
from sqlalchemy import false, func, or_, select, update
from sqlalchemy.orm import Session

from app.models import Defect, Notification, Project, User
from app.services import email_service
from app.services.project_access import accessible_project_ids
from app.services.settings_service import event_enabled, get_setting
from app.utilities.permissions import PROJECTS_VIEW_ALL


def _can_receive_defect_notification(db: Session, u: User, defect: Defect | None) -> bool:
    if defect is None or u.has_permission(PROJECTS_VIEW_ALL):
        return True
    ids = accessible_project_ids(db, u)
    return ids is None or defect.project_id in ids


def notify(
    db: Session, recipients: list[User | None], event: str, title: str, message: str,
    defect: Defect | None = None, exclude: User | None = None,
) -> list[Notification]:
    """Create in-app notifications (and queue emails if enabled) for an event. Respects settings and project access."""
    if not event_enabled(db, event):
        return []
    seen, created = set(), []
    for u in recipients:
        if u is None or not u.is_active or u.id in seen or (exclude and u.id == exclude.id):
            continue
        if not _can_receive_defect_notification(db, u, defect):
            continue
        seen.add(u.id)
        n = Notification(user_id=u.id, defect_id=defect.id if defect else None, type=event, title=title, message=message)
        db.add(n)
        created.append((n, u))
    db.flush()
    if get_setting(db, "notifications").get("email_enabled") and email_service.smtp_configured():
        email_service.send_in_background(
            [(n.id, u.email, f"[DefectTrack] {title}", f"{message}\n\n— DefectTrack") for n, u in created]
        )
    return [n for n, _ in created]


def _scoped_stmt(db: Session, user: User, unread_only: bool = False):
    stmt = (
        select(Notification)
        .outerjoin(Defect, Defect.id == Notification.defect_id)
        .outerjoin(Project, Project.id == Defect.project_id)
        .where(
            Notification.user_id == user.id,
            or_(Notification.defect_id.is_(None), (Defect.is_deleted.is_(False) & Project.is_deleted.is_(False))),
        )
    )
    if not user.has_permission(PROJECTS_VIEW_ALL):
        ids = accessible_project_ids(db, user) or []
        stmt = stmt.where(or_(Notification.defect_id.is_(None), Defect.project_id.in_(ids))) if ids else stmt.where(Notification.defect_id.is_(None))
    if unread_only:
        stmt = stmt.where(Notification.is_read.is_(False))
    return stmt


def list_for_user(db: Session, user: User, unread_only: bool = False, limit: int = 20) -> tuple[list[Notification], int]:
    stmt = _scoped_stmt(db, user, unread_only=unread_only)
    items = list(db.scalars(stmt.order_by(Notification.created_at.desc(), Notification.id.desc()).limit(limit)).unique())
    unread_stmt = _scoped_stmt(db, user, unread_only=True).with_only_columns(func.count(Notification.id))
    unread = db.scalar(unread_stmt)
    return items, unread or 0


def mark_read(db: Session, user: User, notification_id: int) -> None:
    n = db.get(Notification, notification_id)
    if n is None or n.user_id != user.id:
        raise HTTPException(404, "Notification not found.")
    n.is_read = True
    db.commit()


def mark_all_read(db: Session, user: User) -> None:
    db.execute(update(Notification).where(Notification.user_id == user.id).values(is_read=True))
    db.commit()


def mark_defect_read(db: Session, user: User, defect_id: int) -> None:
    res = db.execute(
        update(Notification)
        .where(Notification.user_id == user.id, Notification.defect_id == defect_id, Notification.is_read.is_(False))
        .values(is_read=True)
    )
    if res.rowcount:
        db.commit()
