from datetime import datetime

from app.schemas.common import ORMModel


class PriorityOut(ORMModel):
    id: int
    name: str
    color: str
    sort_order: int
    sla_days: int


class StatusOut(ORMModel):
    id: int
    code: str
    name: str
    color: str
    sort_order: int
    is_initial: bool
    is_closed: bool


class RoleLookup(ORMModel):
    id: int
    code: str
    name: str
    description: str | None = None


class Lookups(ORMModel):
    priorities: list[PriorityOut]
    statuses: list[StatusOut]
    roles: list[RoleLookup]


class ProjectSummary(ORMModel):
    id: int
    name: str
    code: str
    status: str


class NotificationOut(ORMModel):
    id: int
    defect_id: int | None
    type: str
    title: str
    message: str
    is_read: bool
    created_at: datetime


class NotificationList(ORMModel):
    items: list[NotificationOut]
    unread_count: int
