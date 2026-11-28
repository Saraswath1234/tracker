from sqlalchemy import Boolean, ForeignKey, Integer, String, UniqueConstraint
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class Priority(TimestampMixin, Base):
    __tablename__ = "priorities"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)
    color: Mapped[str] = mapped_column(String(7), nullable=False)  # hex, e.g. #DC6464
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    sla_days: Mapped[int] = mapped_column(Integer, default=5, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class Status(TimestampMixin, Base):
    __tablename__ = "statuses"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)  # OPEN, IN_PROGRESS, ...
    name: Mapped[str] = mapped_column(String(60), unique=True, nullable=False)
    color: Mapped[str] = mapped_column(String(7), nullable=False)
    sort_order: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_initial: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_closed: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    # System statuses drive the built-in workflow (retest, aging); they can be renamed/recoloured but not removed.
    is_system: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)


class WorkflowTransition(TimestampMixin, Base):
    """Allowed status changes and which roles may perform them. Validated by the backend in Phase 3."""

    __tablename__ = "workflow_transitions"

    id: Mapped[int] = mapped_column(primary_key=True)
    from_status_id: Mapped[int] = mapped_column(ForeignKey("statuses.id", ondelete="CASCADE"), index=True, nullable=False)
    to_status_id: Mapped[int] = mapped_column(ForeignKey("statuses.id", ondelete="CASCADE"), nullable=False)
    allowed_roles: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)
    requires_comment: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)

    from_status: Mapped[Status] = relationship(foreign_keys=[from_status_id], lazy="joined")
    to_status: Mapped[Status] = relationship(foreign_keys=[to_status_id], lazy="joined")

    __table_args__ = (UniqueConstraint("from_status_id", "to_status_id", name="uq_workflow_transition"),)
