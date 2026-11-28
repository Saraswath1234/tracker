from datetime import datetime

from pydantic import BaseModel, Field

from app.schemas.common import ORMModel


class LoginRequest(BaseModel):
    # Plain string: internal domains such as company.local are common and must be allowed.
    email: str = Field(min_length=3, max_length=255, pattern=r"^[^@\s]+@[^@\s]+$")
    password: str = Field(min_length=1)


class ChangePasswordRequest(BaseModel):
    current_password: str
    new_password: str = Field(min_length=8, max_length=128)


class RoleOut(ORMModel):
    id: int
    code: str
    name: str


class CurrentUser(ORMModel):
    id: int
    full_name: str
    email: str
    role: RoleOut
    permissions: list[str]
    is_admin: bool = False
    last_login_at: datetime | None = None


class TokenResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    user: CurrentUser
