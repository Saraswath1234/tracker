from fastapi import APIRouter, Depends
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user
from app.models import Priority, Role, Status, User
from app.schemas.lookup import Lookups, ProjectSummary
from app.services.project_access import accessible_projects

router = APIRouter(prefix="/api", tags=["lookups"])


@router.get("/lookups", response_model=Lookups)
def lookups(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Priorities (with colours), statuses and roles — all read from the database, never hardcoded in the UI."""
    return Lookups(
        priorities=list(db.scalars(select(Priority).where(Priority.is_active).order_by(Priority.sort_order))),
        statuses=list(db.scalars(select(Status).where(Status.is_active).order_by(Status.sort_order))),
        roles=list(db.scalars(select(Role).order_by(Role.id)).unique()),
    )


@router.get("/projects/accessible", response_model=list[ProjectSummary])
def my_projects(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Projects for the top-bar selector, limited to what this user may see."""
    return accessible_projects(db, user)
