from datetime import datetime
from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel
from app.schemas.defect import ProjectRef


def _strip(v):
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


class ClientDefectIn(BaseModel):
    project_id: int
    module_name: str | None = Field(default=None, max_length=150)
    summary: str = Field(min_length=1, max_length=255)
    description: str | None = Field(default=None, max_length=20000)
    priority: str = Field(default="Medium", max_length=32)
    severity: str = Field(default="Medium", max_length=32)
    status: str = Field(default="Open", max_length=32)
    release: str | None = Field(default=None, max_length=64)
    reported_by: str | None = Field(default=None, max_length=120)
    assigned_developer: str | None = Field(default=None, max_length=120)
    comments: str | None = Field(default=None, max_length=10000)

    _clean = field_validator(
        "module_name", "summary", "description", "release", "reported_by", "assigned_developer", "comments",
        mode="before",
    )(_strip)


class ClientDefectUpdate(BaseModel):
    module_name: str | None = Field(default=None, max_length=150)
    summary: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=20000)
    priority: str | None = Field(default=None, max_length=32)
    severity: str | None = Field(default=None, max_length=32)
    status: str | None = Field(default=None, max_length=32)
    release: str | None = Field(default=None, max_length=64)
    reported_by: str | None = Field(default=None, max_length=120)
    assigned_developer: str | None = Field(default=None, max_length=120)
    comments: str | None = Field(default=None, max_length=10000)

    _clean = field_validator(
        "module_name", "summary", "description", "release", "reported_by", "assigned_developer", "comments",
        mode="before",
    )(_strip)


class ClientDefectOut(ORMModel):
    id: int
    client_code: str
    project: ProjectRef
    source_file: str | None
    module_name: str | None
    summary: str
    description: str | None
    priority: str
    severity: str
    status: str
    release: str | None
    reported_by: str | None
    assigned_developer: str | None
    comments: str | None
    screenshots: list[str] = Field(default_factory=list)
    promoted_defect_id: int | None = None
    promoted_defect_code: str | None = None
    created_at: datetime
    updated_at: datetime
