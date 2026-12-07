from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.models import Defect, Notification, Project, ProjectMember, ProjectModule, Role, Status, User
from app.schemas.project import ProjectIn, ProjectOut, UserRef
from app.services import history_service
from app.services.project_access import accessible_project_ids
from app.utilities.permissions import LEAD_ROLES, RECORDS_DELETE


def _counts(db: Session, project_ids: list[int]) -> dict[int, tuple[int, int]]:
    if not project_ids:
        return {}
    rows = db.execute(
        select(Defect.project_id, func.count(), func.count().filter(Status.is_closed.is_(False)))
        .join(Status, Status.id == Defect.status_id)
        .where(Defect.project_id.in_(project_ids), Defect.is_deleted.is_(False))
        .group_by(Defect.project_id)
    ).all()
    return {pid: (total, open_) for pid, total, open_ in rows}


def to_out(p: Project, counts: dict[int, tuple[int, int]]) -> ProjectOut:
    members = sorted(p.members, key=lambda m: m.user.full_name)
    total, open_ = counts.get(p.id, (0, 0))
    return ProjectOut(
        id=p.id, name=p.name, code=p.code, description=p.description, status=p.status,
        modules=p.modules,
        testers=[UserRef.model_validate(m.user) for m in members if m.member_role == "TESTER"],
        developers=[UserRef.model_validate(m.user) for m in members if m.member_role == "DEVELOPER"],
        defect_count=total, open_count=open_, created_at=p.created_at, updated_at=p.updated_at,
    )


def list_projects(db: Session, user: User, include_inactive: bool = True) -> list[ProjectOut]:
    stmt = select(Project).where(Project.is_deleted.is_(False)).order_by(Project.status, Project.name)
    ids = accessible_project_ids(db, user)
    if ids is not None:
        stmt = stmt.where(Project.id.in_(ids))
    if not include_inactive:
        stmt = stmt.where(Project.status == "Active")
    projects = list(db.scalars(stmt).unique())
    counts = _counts(db, [p.id for p in projects])
    return [to_out(p, counts) for p in projects]


def get_project(db: Session, user: User, project_id: int) -> Project:
    p = db.get(Project, project_id)
    ids = accessible_project_ids(db, user)
    if p is None or p.is_deleted or (ids is not None and p.id not in ids):
        raise HTTPException(404, "Project not found.")
    return p


def _validate_members(db: Session, ids: list[int], role_code: str) -> list[User]:
    ids = list(dict.fromkeys(ids))
    if not ids:
        return []
    users = list(db.scalars(select(User).join(Role).where(User.id.in_(ids))).unique())
    bad = [u.full_name for u in users if u.role.code not in (role_code, *LEAD_ROLES)]
    if len(users) != len(ids):
        raise HTTPException(422, "One or more selected team members no longer exist.")
    if bad:
        label = "testers" if role_code == "TESTER" else "developers"
        raise HTTPException(422, f"Only {label} can be added here: {', '.join(bad)}.")
    return users


def _sync(db: Session, p: Project, body: ProjectIn) -> None:
    # Modules: add new, reactivate, and deactivate removed ones (kept so old defects still show their module).
    wanted = {m.lower(): m for m in body.modules}
    existing = {m.name.lower(): m for m in p.modules}
    for key, name in wanted.items():
        if key in existing:
            existing[key].is_active = True
            existing[key].name = name
        else:
            p.modules.append(ProjectModule(name=name))
    for key, mod in existing.items():
        if key not in wanted:
            in_use = db.scalar(select(func.count()).select_from(Defect).where(Defect.module_id == mod.id)) if mod.id else 0
            if in_use:
                mod.is_active = False
            else:
                p.modules.remove(mod)

    # Members: replace the tester and developer lists.
    target = {(u.id, "TESTER") for u in _validate_members(db, body.tester_ids, "TESTER")}
    target |= {(u.id, "DEVELOPER") for u in _validate_members(db, body.developer_ids, "DEVELOPER")}
    current = {(m.user_id, m.member_role): m for m in p.members}
    for key, m in current.items():
        if key not in target:
            p.members.remove(m)
    added_dev_ids = []
    for uid, role in target - set(current):
        p.members.append(ProjectMember(user_id=uid, member_role=role))
        if role == "DEVELOPER":
            added_dev_ids.append(uid)

    # Seed unread marks for newly added developers on existing open defects in this project.
    if p.id and added_dev_ids:
        open_defects = list(db.scalars(
            select(Defect).join(Status, Status.id == Defect.status_id)
            .where(Defect.project_id == p.id, Defect.is_deleted.is_(False), Status.is_closed.is_(False))
        ).unique())
        if open_defects:
            existing_notifs = set(db.execute(
                select(Notification.user_id, Notification.defect_id).where(
                    Notification.user_id.in_(added_dev_ids),
                    Notification.defect_id.in_([d.id for d in open_defects]),
                )
            ).all())
            for uid in added_dev_ids:
                for d in open_defects:
                    if (uid, d.id) not in existing_notifs:
                        db.add(Notification(
                            user_id=uid,
                            defect_id=d.id,
                            type="defect_created",
                            title=f"Defect {d.defect_code}",
                            message=f"{d.defect_code}: {d.summary}",
                        ))


def _unique_check(db: Session, body: ProjectIn, exclude_id: int | None = None) -> None:
    for field, value, label in (("name", body.name, "name"), ("code", body.code, "prefix")):
        stmt = select(Project).where(func.lower(getattr(Project, field)) == value.lower())
        if exclude_id:
            stmt = stmt.where(Project.id != exclude_id)
        if clash := db.scalar(stmt):
            extra = " It was deleted; an admin can restore it from Settings → Deleted records." if clash.is_deleted else ""
            raise HTTPException(409, f"Another project already uses this {label}.{extra}")


def ensure_project_developer(db: Session, p: Project, email: str | None = None, password: str | None = None) -> User:
    """Create or update a project-scoped developer credential assigned only to this project."""
    import os
    from app.utilities.security import hash_password

    role = db.scalar(select(Role).where(Role.code == "DEVELOPER"))
    default_email = f"developer@{p.code.lower()}"
    target_email = (email or "").strip().lower() or default_email
    full_name = f"{p.code} Developer"

    existing_member = next((m.user for m in p.members if m.member_role == "DEVELOPER"), None) if p.id else None
    dev = existing_member or db.scalar(select(User).where(func.lower(User.email) == target_email))

    if dev is None:
        dev = User(
            full_name=full_name,
            email=target_email,
            password_hash=hash_password(password or os.getenv("DEVELOPER_PASSWORD", "Developer@123")),
            role_id=role.id,
        )
        db.add(dev)
        db.flush()
    else:
        if email and target_email != dev.email.lower():
            clash = db.scalar(select(User.id).where(func.lower(User.email) == target_email, User.id != dev.id))
            if clash is not None:
                raise HTTPException(409, "Another team member already uses this developer email.")
            dev.email = target_email
        if password:
            dev.password_hash = hash_password(password)
        dev.full_name = full_name
        dev.role_id = role.id
        dev.is_active = True

    if not db.scalar(select(ProjectMember.id).where(
        ProjectMember.project_id == p.id, ProjectMember.user_id == dev.id, ProjectMember.member_role == "DEVELOPER"
    )):
        p.members.append(ProjectMember(user_id=dev.id, member_role="DEVELOPER"))
    return dev


def create_project(db: Session, body: ProjectIn) -> Project:
    _unique_check(db, body)
    p = Project(name=body.name, code=body.code, description=body.description, status=body.status)
    db.add(p)
    _sync(db, p, body)
    db.flush()
    if body.developer_email:
        ensure_project_developer(db, p, body.developer_email, body.developer_password)
    try:
        db.commit()
    except IntegrityError:
        db.rollback()
        raise HTTPException(409, "A project with this name or prefix already exists.")
    return p


def update_project(db: Session, project_id: int, body: ProjectIn) -> Project:
    p = db.get(Project, project_id)
    if p is None or p.is_deleted:
        raise HTTPException(404, "Project not found.")
    _unique_check(db, body, exclude_id=p.id)
    if body.code != p.code and p.last_defect_number > 0:
        raise HTTPException(409, "The defect prefix can't change after defects have been logged, so existing IDs stay valid.")
    p.name, p.code, p.description, p.status = body.name, body.code, body.description, body.status
    _sync(db, p, body)
    db.flush()
    if body.developer_email:
        ensure_project_developer(db, p, body.developer_email, body.developer_password)
    db.commit()
    return p


def delete_project(db: Session, user: User, project_id: int) -> None:
    """Soft delete: the project and its defects are hidden but kept, and can be restored."""
    if not user.has_permission(RECORDS_DELETE):
        raise HTTPException(403, "Only an admin can delete records.")
    p = db.get(Project, project_id)
    if p is None or p.is_deleted:
        raise HTTPException(404, "Project not found.")
    from datetime import datetime, timezone
    count = db.scalar(select(func.count()).select_from(Defect).where(Defect.project_id == p.id, Defect.is_deleted.is_(False)))
    p.is_deleted, p.deleted_at, p.deleted_by_id = True, datetime.now(timezone.utc), user.id
    history_service.record_project(db, p, user, "PROJECT_DELETED", note=f"{p.code} · {p.name} ({count} defect(s) hidden with it)")
    db.commit()


def restore_project(db: Session, user: User, project_id: int) -> Project:
    if not user.has_permission(RECORDS_DELETE):
        raise HTTPException(403, "Only an admin can restore records.")
    p = db.get(Project, project_id)
    if p is None or not p.is_deleted:
        raise HTTPException(404, "Deleted project not found.")
    p.is_deleted, p.deleted_at, p.deleted_by_id = False, None, None
    history_service.record_project(db, p, user, "PROJECT_RESTORED")
    db.commit()
    return p


def deleted_projects(db: Session, user: User) -> list[dict]:
    if not user.has_permission(RECORDS_DELETE):
        raise HTTPException(403, "Only an admin can see deleted records.")
    out = []
    for p in db.scalars(select(Project).where(Project.is_deleted).order_by(Project.deleted_at.desc().nulls_last())).unique():
        by = db.get(User, p.deleted_by_id) if p.deleted_by_id else None
        out.append({"id": p.id, "code": p.code, "name": p.name, "deleted_at": p.deleted_at,
                    "deleted_by": {"id": by.id, "full_name": by.full_name} if by else None})
    return out


def project_people(db: Session, project_id: int, role: str) -> list[User]:
    return list(db.scalars(
        select(User).join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == project_id, ProjectMember.member_role == role, User.is_active)
        .order_by(User.full_name)
    ).unique())
