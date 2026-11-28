from fastapi import APIRouter, Depends, Query
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user
from app.models import User
from app.schemas.common import Message
from app.schemas.lookup import NotificationList
from app.services import notification_service

router = APIRouter(prefix="/api/notifications", tags=["notifications"])


@router.get("", response_model=NotificationList)
def list_notifications(
    unread_only: bool = False,
    limit: int = Query(20, ge=1, le=100),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    items, unread = notification_service.list_for_user(db, user, unread_only, limit)
    return NotificationList(items=items, unread_count=unread)


@router.post("/{notification_id}/read", response_model=Message)
def read_one(notification_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    notification_service.mark_read(db, user, notification_id)
    return Message(message="Marked as read.")


@router.post("/read-all", response_model=Message)
def read_all(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    notification_service.mark_all_read(db, user)
    return Message(message="All notifications marked as read.")
