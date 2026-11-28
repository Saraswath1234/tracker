from datetime import datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, ForeignKey, Integer, String, Text, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class Project(TimestampMixin, Base):
    __tablename__ = "projects"

    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(150), unique=True, nullable=False)
    code: Mapped[str] = mapped_column(String(10), unique=True, nullable=False)  # defect prefix, e.g. CAG
    description: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(20), default="Active", nullable=False)
    # Last issued defect number. Incremented under SELECT ... FOR UPDATE so IDs never collide.
    last_defect_number: Mapped[int] = mapped_column(Integer, default=0, nullable=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    modules: Mapped[list["ProjectModule"]] = relationship(
        back_populates="project", cascade="all, delete-orphan", order_by="ProjectModule.name"
    )
    members: Mapped[list["ProjectMember"]] = relationship(back_populates="project", cascade="all, delete-orphan")

    __table_args__ = (
        CheckConstraint("status IN ('Active', 'Inactive')", name="ck_projects_status"),
        CheckConstraint("code ~ '^[A-Z0-9]{2,10}$'", name="ck_projects_code_format"),
    )


class ProjectModule(TimestampMixin, Base):
    __tablename__ = "project_modules"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    name: Mapped[str] = mapped_column(String(120), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)

    project: Mapped[Project] = relationship(back_populates="modules")

    __table_args__ = (UniqueConstraint("project_id", "name", name="uq_project_module_name"),)


class ProjectMember(TimestampMixin, Base):
    """Assigned testers and developers for a project."""

    __tablename__ = "project_members"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True, nullable=False)
    member_role: Mapped[str] = mapped_column(String(20), nullable=False)  # TESTER or DEVELOPER

    project: Mapped[Project] = relationship(back_populates="members")
    user = relationship("User", lazy="joined")

    __table_args__ = (
        UniqueConstraint("project_id", "user_id", "member_role", name="uq_project_member"),
        CheckConstraint("member_role IN ('TESTER', 'DEVELOPER')", name="ck_project_member_role"),
    )
