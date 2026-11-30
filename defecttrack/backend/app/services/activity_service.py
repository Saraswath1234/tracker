from sqlalchemy import desc, false, func, or_, select
from sqlalchemy.orm import Session

from app.models import Defect, DefectHistory, Project, User
from app.services.project_access import accessible_project_ids
from app.utilities.permissions import PROJECTS_VIEW_ALL


def list_activity(db: Session, user: User, f: dict, page: int, page_size: int):
    """Audit trail, including deletions and project-level events. Deleted records stay visible here."""
    project_col = func.coalesce(Defect.project_id, DefectHistory.project_id)
    stmt = (select(DefectHistory, Defect, Project)
            .outerjoin(Defect, Defect.id == DefectHistory.defect_id)
            .outerjoin(Project, Project.id == project_col))
    if not user.has_permission(PROJECTS_VIEW_ALL):
        ids = accessible_project_ids(db, user) or []
        stmt = stmt.where(project_col.in_(ids)) if ids else stmt.where(false())
    if q := (f.get("search") or "").strip():
        like = f"%{q}%"
        stmt = stmt.where(or_(Defect.defect_code.ilike(like), Defect.summary.ilike(like), DefectHistory.note.ilike(like),
                              DefectHistory.old_value.ilike(like), DefectHistory.new_value.ilike(like),
                              Project.code.ilike(like), Project.name.ilike(like)))
    if f.get("project_id"):
        stmt = stmt.where(project_col == f["project_id"])
    if f.get("actor_id"):
        stmt = stmt.where(DefectHistory.actor_id == f["actor_id"])
    if f.get("action"):
        stmt = stmt.where(DefectHistory.action.in_(f["action"].split(",")))
    if f.get("date_from"):
        stmt = stmt.where(DefectHistory.created_at >= f["date_from"])
    if f.get("date_to"):
        stmt = stmt.where(DefectHistory.created_at < f["date_to"])
    total = db.scalar(select(func.count()).select_from(stmt.with_only_columns(DefectHistory.id).order_by(None).subquery()))
    rows = db.execute(stmt.order_by(desc(DefectHistory.created_at), desc(DefectHistory.id))
                      .offset((page - 1) * page_size).limit(page_size)).unique().all()
    items = [{
        "id": h.id, "action": h.action, "field_name": h.field_name, "old_value": h.old_value, "new_value": h.new_value,
        "note": h.note, "created_at": h.created_at,
        "actor": {"id": h.actor.id, "full_name": h.actor.full_name} if h.actor else None,
        "defect": {
            "id": d.id,
            "defect_code": (h.old_value if h.action == "DELETED" and h.old_value else d.defect_code.split("#DEL")[0]),
            "summary": d.summary,
            "is_deleted": d.is_deleted,
        } if d else None,
        "project": {"id": p.id, "code": p.code, "name": p.name, "is_deleted": p.is_deleted} if p else None,
    } for h, d, p in rows]
    return items, total or 0
