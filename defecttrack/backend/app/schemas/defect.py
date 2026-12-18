from datetime import datetime

from pydantic import BaseModel, Field, field_validator

from app.schemas.common import ORMModel
from app.schemas.project import UserRef


def _clean(v):
    if isinstance(v, str):
        v = v.strip()
        return v or None
    return v


class DefectBase(BaseModel):
    module_name: str | None = Field(default=None, max_length=120)
    developer_name: str | None = Field(default=None, max_length=120)
    tester_name: str | None = Field(default=None, max_length=120)
    summary: str | None = Field(default=None, max_length=255)
    description: str | None = Field(default=None, max_length=20000)
    environment: str | None = Field(default=None, max_length=120)
    application_url: str | None = Field(default=None, max_length=500)
    priority_id: int | None = None
    severity: str | None = Field(default="Medium", max_length=32)
    release: str | None = Field(default=None, max_length=64)
    testing_phase: str | None = Field(default=None, max_length=64)
    rca: str | None = Field(default=None, max_length=64)
    source: str = Field(default="QA", max_length=20)

    _strip = field_validator(
        "module_name", "developer_name", "tester_name", "summary", "description",
        "environment", "application_url", "release", "testing_phase", "rca", mode="before",
    )(_clean)

    @field_validator("application_url")
    @classmethod
    def url_ok(cls, v):
        if v and not v.lower().startswith(("http://", "https://")):
            raise ValueError("URL must start with http:// or https://")
        return v


REQUIRED_ON_CREATE = {
    "module_name": "Module", "tester_name": "Tester name", "summary": "Summary", "description": "Description",
    "environment": "Environment", "priority_id": "Priority",
}


class DefectCreate(DefectBase):
    project_id: int


class DefectUpdate(DefectBase):
    """PATCH semantics: only fields present in the request are changed."""


class TransitionIn(BaseModel):
    to_status_id: int
    comment: str | None = Field(default=None, max_length=10000)


class RetestIn(BaseModel):
    result: str
    comments: str = Field(min_length=1, max_length=10000)

    @field_validator("result")
    @classmethod
    def result_ok(cls, v):
        v = v.upper()
        if v not in ("PASS", "ACCEPT", "FAIL"):
            raise ValueError("Result must be PASS, ACCEPT, or FAIL.")
        return v

    @field_validator("comments")
    @classmethod
    def not_blank(cls, v):
        if not v.strip():
            raise ValueError("Comments are required.")
        return v.strip()


class CommentIn(BaseModel):
    body: str = Field(min_length=1, max_length=10000)
    parent_id: int | None = None
    mention_ids: list[int] = Field(default_factory=list)

    @field_validator("body")
    @classmethod
    def not_blank(cls, v):
        if not v.strip():
            raise ValueError("Write a comment first.")
        return v.strip()


class Ref(ORMModel):
    id: int
    name: str


class ProjectRef(ORMModel):
    id: int
    code: str
    name: str


class ColorRef(ORMModel):
    id: int
    name: str
    color: str


class StatusRef(ColorRef):
    code: str
    is_closed: bool


class DefectListItem(ORMModel):
    id: int
    defect_code: str
    project: ProjectRef
    module_name: str | None
    developer_name: str | None
    tester_name: str | None
    summary: str
    priority: ColorRef
    severity: str | None = "Medium"
    release: str | None = None
    testing_phase: str | None = None
    rca: str | None = None
    source: str = "QA"
    status: StatusRef
    assigned_developer: UserRef | None
    assigned_tester: UserRef | None
    created_at: datetime
    updated_at: datetime
    fixed_at: datetime | None
    age_days: int = 0
    sla_breached: bool = False
    is_new: bool = False


class DefectPage(BaseModel):
    items: list[DefectListItem]
    total: int
    page: int
    page_size: int


class DeletedDefect(ORMModel):
    id: int
    defect_code: str
    summary: str
    project: ProjectRef
    deleted_at: datetime | None
    deleted_by: UserRef | None

    @field_validator("defect_code", mode="before")
    @classmethod
    def _clean_deleted_code(cls, v: str) -> str:
        return v.split("#DEL")[0] if isinstance(v, str) else v


class AttachmentOut(ORMModel):
    id: int
    file_name: str
    content_type: str
    size_bytes: int
    uploaded_by_id: int
    created_at: datetime


class CommentOut(ORMModel):
    id: int
    parent_id: int | None = None
    body: str
    author: UserRef
    created_at: datetime
    attachments: list[AttachmentOut] = []


class HistoryOut(ORMModel):
    id: int
    action: str
    field_name: str | None
    old_value: str | None
    new_value: str | None
    note: str | None
    actor: UserRef | None
    created_at: datetime


class RetestOut(ORMModel):
    id: int
    result: str
    comments: str
    tester: UserRef
    created_at: datetime


class TransitionOption(BaseModel):
    to_status_id: int
    name: str
    code: str
    color: str
    requires_comment: bool


class DefectPermissions(BaseModel):
    can_edit: bool
    can_assign_developer: bool
    can_assign_tester: bool
    can_delete: bool
    can_delete_comments: bool
    can_comment: bool
    can_retest: bool
    can_upload: bool
    transitions: list[TransitionOption]


class DefectDetail(DefectListItem):
    description: str | None
    environment: str | None
    application_url: str | None
    created_by: UserRef
    closed_at: datetime | None
    attachments: list[AttachmentOut]
    comments: list[CommentOut]
    history: list[HistoryOut]
    retests: list[RetestOut]
    permissions: DefectPermissions


class TesterOption(BaseModel):
    names: list[str]


class PendingRetestItem(DefectListItem):
    previous_failures: int = 0
    last_retest_result: str | None = None
    developer_comment: str | None = None
