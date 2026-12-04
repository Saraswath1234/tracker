from typing import Any

from fastapi import APIRouter, Body, Depends, HTTPException
from pydantic import ValidationError
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user, require_permission
from app.models import ApplicationSetting, Defect, Priority, Role, Status, User, WorkflowTransition
from app.scheduler.jobs import send_reminders
from app.schemas.settings import (
    APP_SETTING_MODELS, PriorityIn, RolePermissionsIn, SeveritiesIn, StatusCreate, StatusIn, WorkflowIn,
)
from app.services import email_service
from app.services.settings_service import get_setting, set_setting
from app.utilities.permissions import LOCKED_PERMISSIONS, PERMISSION_CATALOG, ROLE_CODES, SETTINGS_MANAGE

router = APIRouter(prefix="/api/settings", tags=["settings"])
admin = require_permission(SETTINGS_MANAGE)


def _p(p: Priority) -> dict:
    return {k: getattr(p, k) for k in ("id", "name", "color", "sla_days", "sort_order", "is_active")}


def _s(s: Status) -> dict:
    return {k: getattr(s, k) for k in ("id", "code", "name", "color", "sort_order", "is_initial", "is_closed", "is_system", "is_active")}


@router.get("/public")
def public(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Settings every signed-in user needs (defect form options)."""
    return {k: get_setting(db, k) for k in ("environments", "severities", "assignment_rules", "attachments", "ai_features")}


@router.get("")
def all_settings(db: Session = Depends(get_db), _: User = Depends(admin)):
    rows = [r for r in db.scalars(select(ApplicationSetting)).all() if r.key != "schema_migrations"]
    app_values = {r.key: get_setting(db, r.key) for r in rows}
    return {
        "priorities": [_p(p) for p in db.scalars(select(Priority).order_by(Priority.sort_order))],
        "severities": get_setting(db, "severities"),
        "statuses": [_s(s) for s in db.scalars(select(Status).order_by(Status.is_active.desc(), Status.sort_order))],
        "transitions": [{"id": t.id, "from_status_id": t.from_status_id, "to_status_id": t.to_status_id,
                         "allowed_roles": t.allowed_roles, "requires_comment": t.requires_comment}
                        for t in db.scalars(select(WorkflowTransition)).unique()],
        "roles": [{"id": r.id, "code": r.code, "name": r.name, "permissions": r.permissions}
                  for r in db.scalars(select(Role).order_by(Role.id)).unique()],
        "permission_catalog": [{"key": k, "group": g, "label": l} for k, g, l in PERMISSION_CATALOG],
        "app": app_values,
        "smtp_configured": email_service.smtp_configured(),
    }


@router.post("/priorities", status_code=201)
def add_priority(body: PriorityIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    if db.scalar(select(Priority).where(func.lower(Priority.name) == body.name.strip().lower())):
        raise HTTPException(409, "A priority with this name already exists.")
    p = Priority(**body.model_dump() | {"name": body.name.strip()})
    db.add(p)
    db.commit()
    return _p(p)


@router.put("/severities")
def save_severities(body: SeveritiesIn, db: Session = Depends(get_db), user: User = Depends(admin)):
    items = sorted(
        [{"name": s.name.strip(), "color": s.color.upper(), "sort_order": s.sort_order, "is_active": s.is_active} for s in body.severities],
        key=lambda x: x["sort_order"],
    )
    set_setting(db, "severities", items, user.id)
    db.commit()
    return items


@router.put("/priorities/{pid}")
def update_priority(pid: int, body: PriorityIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    p = db.get(Priority, pid)
    if p is None:
        raise HTTPException(404, "Priority not found.")
    if db.scalar(select(Priority).where(func.lower(Priority.name) == body.name.strip().lower(), Priority.id != pid)):
        raise HTTPException(409, "A priority with this name already exists.")
    if not body.is_active and db.scalar(select(func.count()).select_from(Priority).where(Priority.is_active, Priority.id != pid)) == 0:
        raise HTTPException(409, "At least one priority must stay active.")
    for k, v in body.model_dump().items():
        setattr(p, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return _p(p)


@router.put("/severities")
def save_severities(body: SeveritiesIn, db: Session = Depends(get_db), user: User = Depends(admin)):
    items = sorted(
        [{"name": s.name.strip(), "color": s.color.upper(), "sort_order": s.sort_order, "is_active": s.is_active} for s in body.severities],
        key=lambda x: x["sort_order"],
    )
    set_setting(db, "severities", items, user.id)
    db.commit()
    return items


@router.post("/statuses", status_code=201)
def add_status(body: StatusCreate, db: Session = Depends(get_db), _: User = Depends(admin)):
    if db.scalar(select(Status).where((Status.code == body.code) | (func.lower(Status.name) == body.name.strip().lower()))):
        raise HTTPException(409, "A status with this name or code already exists.")
    s = Status(**body.model_dump() | {"name": body.name.strip()})
    db.add(s)
    db.commit()
    return _s(s)


@router.put("/statuses/{sid}")
def update_status(sid: int, body: StatusIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    s = db.get(Status, sid)
    if s is None:
        raise HTTPException(404, "Status not found.")
    if s.is_system and (not body.is_active or body.is_closed != s.is_closed):
        raise HTTPException(409, "Built-in statuses can be renamed and recoloured, but not deactivated or reclassified.")
    if not body.is_active and db.scalar(select(func.count()).select_from(Defect).where(Defect.status_id == sid, Defect.is_deleted.is_(False))):
        raise HTTPException(409, "Defects are still in this status. Move them before deactivating it.")
    if db.scalar(select(Status).where(func.lower(Status.name) == body.name.strip().lower(), Status.id != sid)):
        raise HTTPException(409, "A status with this name already exists.")
    for k, v in body.model_dump().items():
        setattr(s, k, v.strip() if isinstance(v, str) else v)
    db.commit()
    return _s(s)


@router.put("/workflow")
def save_workflow(body: WorkflowIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    status_ids = set(db.scalars(select(Status.id)))
    seen = set()
    for t in body.transitions:
        if t.from_status_id not in status_ids or t.to_status_id not in status_ids or t.from_status_id == t.to_status_id:
            raise HTTPException(422, "Each rule needs two different, existing statuses.")
        if (t.from_status_id, t.to_status_id) in seen:
            raise HTTPException(422, "The same status change is listed twice.")
        if not t.allowed_roles or set(t.allowed_roles) - ROLE_CODES:
            raise HTTPException(422, "Each rule needs at least one valid role.")
        seen.add((t.from_status_id, t.to_status_id))
    for t in db.scalars(select(WorkflowTransition)).unique():
        db.delete(t)
    db.flush()
    for t in body.transitions:
        db.add(WorkflowTransition(**t.model_dump()))
    db.commit()
    return {"message": "Workflow saved.", "count": len(body.transitions)}


@router.put("/roles/{rid}/permissions")
def set_permissions(rid: int, body: RolePermissionsIn, db: Session = Depends(get_db), _: User = Depends(admin)):
    r = db.get(Role, rid)
    if r is None:
        raise HTTPException(404, "Role not found.")
    valid = {k for k, _, _ in PERMISSION_CATALOG}
    perms = [p for p in dict.fromkeys(body.permissions) if p in valid]
    locked = LOCKED_PERMISSIONS.get(r.code, set())
    if not locked.issubset(perms):
        labels = [l for k, _, l in PERMISSION_CATALOG if k in locked - set(perms)]
        raise HTTPException(409, f"{r.name} must keep: {'; '.join(labels)}. Otherwise nobody could administer DefectTrack.")
    r.permissions = perms
    db.commit()
    return {"id": r.id, "code": r.code, "name": r.name, "permissions": r.permissions}


@router.put("/app/{key}")
def set_app_setting(key: str, value: Any = Body(...), db: Session = Depends(get_db), user: User = Depends(admin)):
    if key == "environments":
        if not isinstance(value, list) or not all(isinstance(v, str) and v.strip() for v in value) or not value:
            raise HTTPException(422, "Environments must be a list of names.")
        clean = list(dict.fromkeys(v.strip() for v in value))
    elif key in APP_SETTING_MODELS:
        try:
            clean = APP_SETTING_MODELS[key].model_validate(value).model_dump()
        except ValidationError as exc:
            raise HTTPException(422, "; ".join(e["msg"] for e in exc.errors()))
    else:
        raise HTTPException(404, "Unknown setting.")
    set_setting(db, key, clean, user.id)
    db.commit()
    return {"key": key, "value": clean}


@router.post("/reminders/run")
def run_reminders(_: User = Depends(admin)):
    return {"sent": send_reminders(force=True)}
