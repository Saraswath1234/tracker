from fastapi import APIRouter, Depends, HTTPException, status
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user, require_permission
from app.models import User
from app.schemas.common import Message
from app.schemas.project import UserRef
from app.schemas.user import PasswordReset, UserCreate, UserOut, UserUpdate
from app.services import user_service as svc
from app.utilities.permissions import TEAM_MANAGE, TEAM_VIEW

router = APIRouter(prefix="/api/users", tags=["team"])


@router.get("", response_model=list[UserOut])
def list_users(include_inactive: bool = True, db: Session = Depends(get_db), user: User = Depends(require_permission(TEAM_VIEW))):
    if not user.is_admin:
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Only admins can view the Team Members page.")
    return [svc.to_out(db, u) for u in svc.list_users(db, include_inactive)]


@router.get("/options", response_model=list[UserRef])
def options(role: str | None = None, db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Active people for filter and assignment dropdowns."""
    return svc.list_users(db, include_inactive=False, role_code=role)


@router.post("", response_model=UserOut, status_code=201)
def create(body: UserCreate, db: Session = Depends(get_db), actor: User = Depends(require_permission(TEAM_MANAGE))):
    return svc.to_out(db, svc.create_user(db, actor, body))


@router.patch("/{user_id}", response_model=UserOut)
def update(user_id: int, body: UserUpdate, db: Session = Depends(get_db), actor: User = Depends(require_permission(TEAM_MANAGE))):
    return svc.to_out(db, svc.update_user(db, actor, user_id, body))


@router.post("/{user_id}/reset-password", response_model=Message)
def reset(user_id: int, body: PasswordReset, db: Session = Depends(get_db), actor: User = Depends(require_permission(TEAM_MANAGE))):
    svc.reset_password(db, actor, user_id, body.new_password)
    return Message(message="Password reset.")
