from fastapi import APIRouter, Depends
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user, require_permission
from app.models import User
from app.schemas.common import Message
from app.schemas.project import ProjectIn, ProjectOut, UserRef
from app.services import project_service as svc
from app.utilities.permissions import PROJECTS_MANAGE

router = APIRouter(prefix="/api/projects", tags=["projects"])


@router.get("", response_model=list[ProjectOut])
def list_projects(include_inactive: bool = True, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.list_projects(db, user, include_inactive)


@router.get("/deleted")
def deleted(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.deleted_projects(db, user)


@router.get("/{project_id}", response_model=ProjectOut)
def get_project(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = svc.get_project(db, user, project_id)
    return svc.to_out(p, svc._counts(db, [p.id]))


@router.get("/{project_id}/people", response_model=dict[str, list[UserRef]])
def project_people(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    """Testers and developers assigned to a project, for assignment dropdowns."""
    svc.get_project(db, user, project_id)
    return {
        "testers": svc.project_people(db, project_id, "TESTER"),
        "developers": svc.project_people(db, project_id, "DEVELOPER"),
    }


@router.post("", response_model=ProjectOut, status_code=201)
def create(body: ProjectIn, db: Session = Depends(get_db), _: User = Depends(require_permission(PROJECTS_MANAGE))):
    p = svc.create_project(db, body)
    return svc.to_out(p, {})


@router.put("/{project_id}", response_model=ProjectOut)
def update(project_id: int, body: ProjectIn, db: Session = Depends(get_db), _: User = Depends(require_permission(PROJECTS_MANAGE))):
    p = svc.update_project(db, project_id, body)
    return svc.to_out(p, svc._counts(db, [p.id]))


@router.delete("/{project_id}", response_model=Message)
def delete(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    svc.delete_project(db, user, project_id)
    return Message(message="Project deleted. An admin can restore it from Settings → Deleted records.")


@router.post("/{project_id}/restore", response_model=Message)
def restore(project_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    p = svc.restore_project(db, user, project_id)
    return Message(message=f"{p.code} restored.")
