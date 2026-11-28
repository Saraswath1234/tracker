from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Defect, ProjectMember, Role, Status, User
from app.schemas.user import MemberProject, UserCreate, UserOut, UserUpdate
from app.utilities.security import hash_password


def to_out(db: Session, u: User) -> UserOut:
    memberships = db.scalars(select(ProjectMember).where(ProjectMember.user_id == u.id)).unique()
    open_assigned = db.scalar(
        select(func.count()).select_from(Defect).join(Status, Status.id == Defect.status_id)
        .where(Defect.is_deleted.is_(False), Status.is_closed.is_(False),
               (Defect.assigned_developer_id == u.id) | (Defect.assigned_tester_id == u.id)))
    return UserOut.model_validate({
        **{k: getattr(u, k) for k in ("id", "full_name", "email", "role", "is_active", "last_login_at", "created_at")},
        "projects": [MemberProject(id=m.project.id, code=m.project.code, name=m.project.name, member_role=m.member_role)
                     for m in memberships],
        "open_assigned": open_assigned or 0,
    })


def list_users(db: Session, include_inactive: bool = True, role_code: str | None = None) -> list[User]:
    stmt = select(User).join(Role).order_by(User.is_active.desc(), User.full_name)
    if not include_inactive:
        stmt = stmt.where(User.is_active)
    if role_code:
        stmt = stmt.where(Role.code == role_code)
    return list(db.scalars(stmt).unique())


def _email_free(db: Session, email: str, exclude: int | None = None):
    stmt = select(User.id).where(func.lower(User.email) == email.lower())
    if exclude:
        stmt = stmt.where(User.id != exclude)
    if db.scalar(stmt):
        raise HTTPException(409, "Another team member already uses this email.")


def _role(db: Session, role_id: int) -> Role:
    r = db.get(Role, role_id)
    if r is None:
        raise HTTPException(422, "Choose a valid role.")
    return r


def _guard_admin_role(actor: User, role: Role) -> None:
    if role.code == "ADMIN" and not actor.is_admin:
        raise HTTPException(403, "Only an admin can give someone the Admin role.")


def create_user(db: Session, actor: User, body: UserCreate) -> User:
    _email_free(db, body.email)
    _guard_admin_role(actor, _role(db, body.role_id))
    u = User(full_name=body.full_name, email=body.email.lower(), role_id=body.role_id, password_hash=hash_password(body.password))
    db.add(u)
    db.commit()
    return u


def update_user(db: Session, actor: User, user_id: int, body: UserUpdate) -> User:
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Team member not found.")
    f = body.model_fields_set
    if "email" in f and body.email:
        _email_free(db, body.email, u.id)
        u.email = body.email.strip().lower()
    if "full_name" in f and body.full_name:
        u.full_name = body.full_name.strip()
    if "role_id" in f and body.role_id and body.role_id != u.role_id:
        if u.id == actor.id:
            raise HTTPException(409, "You can't change your own role.")
        new_role = _role(db, body.role_id)
        _guard_admin_role(actor, new_role)
        _guard_admin_role(actor, u.role)  # only admins can demote an admin
        if u.has_admin_access and not actor.is_admin:
            raise HTTPException(403, "Only an admin can change an admin user's role.")
        # Keep project memberships consistent with the new role.
        for m in db.scalars(select(ProjectMember).where(ProjectMember.user_id == u.id)).unique():
            if new_role.code in ("TESTER", "DEVELOPER") and m.member_role != new_role.code:
                db.delete(m)
        u.role_id = new_role.id
    if "is_active" in f and body.is_active is not None:
        if u.is_admin and not actor.is_admin:
            raise HTTPException(403, "Only an admin can deactivate an admin.")
        if u.id == actor.id and not body.is_active:
            raise HTTPException(409, "You can't deactivate your own account.")
        u.is_active = body.is_active
    db.commit()
    db.refresh(u)
    return u


def reset_password(db: Session, actor: User, user_id: int, password: str) -> None:
    u = db.get(User, user_id)
    if u is None:
        raise HTTPException(404, "Team member not found.")
    if u.is_admin and not actor.is_admin:
        raise HTTPException(403, "Only an admin can reset an admin's password.")
    u.password_hash = hash_password(password)
    db.commit()
