from datetime import datetime, timezone

from fastapi import HTTPException, status
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import User
from app.utilities.security import create_access_token, hash_password, verify_password


def authenticate(db: Session, email: str, password: str) -> tuple[str, User]:
    user = db.scalar(select(User).where(func.lower(User.email) == email.lower()))
    # Same message for unknown email and wrong password, so accounts can't be enumerated.
    if user is None or not verify_password(password, user.password_hash):
        raise HTTPException(status.HTTP_401_UNAUTHORIZED, "Email or password is incorrect.")
    if not user.is_active:
        raise HTTPException(status.HTTP_403_FORBIDDEN, "This account is deactivated. Contact your test lead.")
    user.last_login_at = datetime.now(timezone.utc)
    db.commit()
    return create_access_token(user.id), user


def change_password(db: Session, user: User, current: str, new: str) -> None:
    if not verify_password(current, user.password_hash):
        raise HTTPException(status.HTTP_400_BAD_REQUEST, "Current password is incorrect.")
    user.password_hash = hash_password(new)
    db.commit()
