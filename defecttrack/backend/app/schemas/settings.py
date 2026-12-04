from pydantic import BaseModel, Field, field_validator

HEX = r"^#[0-9A-Fa-f]{6}$"


class PriorityIn(BaseModel):
    name: str = Field(min_length=1, max_length=40)
    color: str = Field(pattern=HEX)
    sla_days: int = Field(ge=1, le=365)
    sort_order: int = Field(ge=0, le=999)
    is_active: bool = True


class StatusIn(BaseModel):
    name: str = Field(min_length=1, max_length=60)
    color: str = Field(pattern=HEX)
    sort_order: int = Field(ge=0, le=999)
    is_closed: bool = False
    is_active: bool = True


class StatusCreate(StatusIn):
    code: str = Field(min_length=2, max_length=40)

    @field_validator("code")
    @classmethod
    def code_ok(cls, v):
        v = v.strip().upper().replace(" ", "_")
        if not v.replace("_", "").isalnum():
            raise ValueError("Use letters, numbers and underscores.")
        return v


class TransitionIn(BaseModel):
    from_status_id: int
    to_status_id: int
    allowed_roles: list[str]
    requires_comment: bool = False


class WorkflowIn(BaseModel):
    transitions: list[TransitionIn]


class RolePermissionsIn(BaseModel):
    permissions: list[str]


class Reminders(BaseModel):
    enabled: bool
    frequency_hours: int = Field(ge=1, le=168)
    pending_retest_days: int = Field(ge=1, le=60)


class Notifications(BaseModel):
    email_enabled: bool
    events: dict[str, bool]


class DefectIdFormat(BaseModel):
    separator: str = Field(max_length=1)
    infix: str = Field(max_length=6, pattern=r"^[A-Za-z0-9]*$")
    padding: int = Field(ge=1, le=8)


class AssignmentRules(BaseModel):
    testers_can_assign_developer: bool


class Attachments(BaseModel):
    max_size_mb: int = Field(ge=1, le=50)
    allowed_types: list[str]


class AiFeatures(BaseModel):
    enabled: bool


class SeverityItem(BaseModel):
    name: str = Field(min_length=1, max_length=32)
    color: str = Field(pattern=HEX)
    sort_order: int = Field(ge=0, le=999)
    is_active: bool = True


class SeveritiesIn(BaseModel):
    severities: list[SeverityItem]

    @field_validator("severities")
    @classmethod
    def check_severities(cls, items: list[SeverityItem]):
        seen = set()
        for item in items:
            key = item.name.strip().lower()
            if not key:
                raise ValueError("Severity name cannot be empty.")
            if key in seen:
                raise ValueError(f"Duplicate severity '{item.name.strip()}'.")
            seen.add(key)
        if not any(i.is_active for i in items):
            raise ValueError("At least one severity must stay active.")
        return items


APP_SETTING_MODELS = {
    "reminders": Reminders, "notifications": Notifications, "defect_id_format": DefectIdFormat,
    "assignment_rules": AssignmentRules, "attachments": Attachments, "ai_features": AiFeatures,
}
