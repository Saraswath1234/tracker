from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel

EMAIL_PATTERN = r"^[^@\s]+@[^@\s]+\.[^@\s]+$|^[^@\s]+@[^@\s]+$"


class UserCreate(BaseModel):
    full_name: str = Field(min_length=2, max_length=120)
    email: str = Field(max_length=255, pattern=EMAIL_PATTERN)
    role_id: int
    password: str = Field(min_length=8, max_length=128)

    @field_validator("full_name", "email")
    @classmethod
    def strip(cls, v):
        return v.strip()


class UserUpdate(BaseModel):
    full_name: str | None = Field(default=None, min_length=2, max_length=120)
    email: str | None = Field(default=None, max_length=255, pattern=EMAIL_PATTERN)
    role_id: int | None = None
    is_active: bool | None = None


class PasswordReset(BaseModel):
    new_password: str = Field(min_length=8, max_length=128)


class MemberProject(BaseModel):
    id: int
    code: str
    name: str
    member_role: str


class RoleMini(ORMModel):
    id: int
    code: str
    name: str


class UserOut(ORMModel):
    id: int
    full_name: str
    email: str
    role: RoleMini
    is_active: bool
    last_login_at: datetime | None
    created_at: datetime
    projects: list[MemberProject] = []
    open_assigned: int = 0
