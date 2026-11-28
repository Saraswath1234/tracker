from sqlalchemy import Select, false, select
from sqlalchemy.orm import Session

from app.models import Defect, Project, ProjectMember, User
from app.utilities.permissions import PROJECTS_VIEW_ALL


def accessible_project_ids(db: Session, user: User) -> list[int] | None:
    """None means unrestricted (test leads). Otherwise the projects the user is a member of."""
    if user.has_permission(PROJECTS_VIEW_ALL):
        return None
    return list(db.scalars(select(ProjectMember.project_id).where(ProjectMember.user_id == user.id).distinct()))


def accessible_projects(db: Session, user: User, include_inactive: bool = False) -> list[Project]:
    stmt = select(Project).where(Project.is_deleted.is_(False)).order_by(Project.name)
    ids = accessible_project_ids(db, user)
    if ids is not None:
        stmt = stmt.where(Project.id.in_(ids))
    if not include_inactive:
        stmt = stmt.where(Project.status == "Active")
    return list(db.scalars(stmt).unique())


def scope_defects(db: Session, user: User, stmt: Select, include_deleted: bool = False) -> Select:
    """Restrict a query on Defect to what the user may see.
    Test leads/admins: everything. Testers and developers: defects in their projects."""
    if not include_deleted:
        stmt = stmt.where(Defect.is_deleted.is_(False))
    if user.has_permission(PROJECTS_VIEW_ALL):
        return stmt
    ids = accessible_project_ids(db, user) or []
    return stmt.where(Defect.project_id.in_(ids)) if ids else stmt.where(false())


def can_view_defect(db: Session, user: User, defect: Defect) -> bool:
    if defect.is_deleted:
        return False
    if user.has_permission(PROJECTS_VIEW_ALL):
        return True
    return defect.project_id in (accessible_project_ids(db, user) or [])
