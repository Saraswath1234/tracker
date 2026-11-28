from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel


class UserRef(ORMModel):
    id: int
    full_name: str
    email: str | None = None


class ModuleOut(ORMModel):
    id: int
    name: str
    is_active: bool


class ProjectIn(BaseModel):
    name: str = Field(min_length=2, max_length=150)
    code: str = Field(min_length=2, max_length=10)
    description: str | None = Field(default=None, max_length=2000)
    status: str = "Active"
    modules: list[str] = Field(default_factory=list)
    tester_ids: list[int] = Field(default_factory=list)
    developer_ids: list[int] = Field(default_factory=list)
    developer_email: str | None = Field(default=None, max_length=255, pattern=r"^[^@\s]+@[^@\s]+$")
    developer_password: str | None = Field(default=None, max_length=128)

    @field_validator("name", "description", "developer_email", mode="before")
    @classmethod
    def strip(cls, v):
        if isinstance(v, str):
            v = v.strip()
            return v or None
        return v

    @field_validator("developer_password", mode="before")
    @classmethod
    def password_ok(cls, v):
        if isinstance(v, str):
            v = v.strip()
            if not v:
                return None
            if len(v) < 8:
                raise ValueError("Developer password must be at least 8 characters.")
        return v

    @field_validator("code")
    @classmethod
    def code_format(cls, v: str) -> str:
        v = v.strip().upper()
        if not v.isalnum():
            raise ValueError("Prefix can only contain letters and numbers.")
        return v

    @field_validator("status")
    @classmethod
    def status_ok(cls, v: str) -> str:
        if v not in ("Active", "Inactive"):
            raise ValueError("Status must be Active or Inactive.")
        return v

    @field_validator("modules")
    @classmethod
    def clean_modules(cls, v: list[str]) -> list[str]:
        out, seen = [], set()
        for m in v:
            m = m.strip()
            if m and m.lower() not in seen:
                if len(m) > 120:
                    raise ValueError("Module names must be 120 characters or fewer.")
                seen.add(m.lower())
                out.append(m)
        return out


class ProjectOut(ORMModel):
    id: int
    name: str
    code: str
    description: str | None
    status: str
    modules: list[ModuleOut]
    testers: list[UserRef]
    developers: list[UserRef]
    defect_count: int = 0
    open_count: int = 0
    created_at: datetime
    updated_at: datetime
