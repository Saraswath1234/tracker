from datetime import datetime

from sqlalchemy import BigInteger, Boolean, CheckConstraint, DateTime, ForeignKey, Index, LargeBinary, String, Text, func
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class Defect(TimestampMixin, Base):
    __tablename__ = "defects"

    id: Mapped[int] = mapped_column(primary_key=True)
    defect_code: Mapped[str] = mapped_column(String(30), unique=True, nullable=False)  # CAG-DEF-001
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="RESTRICT"), nullable=False)
    module_id: Mapped[int | None] = mapped_column(ForeignKey("project_modules.id", ondelete="SET NULL"))
    summary: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    steps_to_reproduce: Mapped[str | None] = mapped_column(Text)
    expected_result: Mapped[str | None] = mapped_column(Text)
    actual_result: Mapped[str | None] = mapped_column(Text)
    environment: Mapped[str | None] = mapped_column(String(120))
    application_url: Mapped[str | None] = mapped_column(String(500))
    # Typed by the user. module_id / assigned_*_id are filled only when the text matches a known module or user.
    module_name: Mapped[str | None] = mapped_column(String(120))
    developer_name: Mapped[str | None] = mapped_column(String(120))
    tester_name: Mapped[str | None] = mapped_column(String(120))
    priority_id: Mapped[int] = mapped_column(ForeignKey("priorities.id", ondelete="RESTRICT"), nullable=False)
    severity: Mapped[str | None] = mapped_column(String(32), nullable=True, default="Medium")
    release: Mapped[str | None] = mapped_column(String(64))
    testing_phase: Mapped[str | None] = mapped_column(String(64))
    rca: Mapped[str | None] = mapped_column(String(64))
    source: Mapped[str] = mapped_column(String(20), default="QA", nullable=False)
    status_id: Mapped[int] = mapped_column(ForeignKey("statuses.id", ondelete="RESTRICT"), nullable=False)
    created_by_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    assigned_developer_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    assigned_tester_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    fixed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    project = relationship("Project", lazy="joined")
    module = relationship("ProjectModule", lazy="joined")
    priority = relationship("Priority", lazy="joined")
    status = relationship("Status", lazy="joined")
    created_by = relationship("User", foreign_keys=[created_by_id], lazy="joined")
    assigned_developer = relationship("User", foreign_keys=[assigned_developer_id], lazy="joined")
    assigned_tester = relationship("User", foreign_keys=[assigned_tester_id], lazy="joined")
    deleted_by = relationship("User", foreign_keys=[deleted_by_id], lazy="joined")

    comments: Mapped[list["DefectComment"]] = relationship(
        back_populates="defect", cascade="all, delete-orphan", order_by="DefectComment.created_at",
        primaryjoin="and_(DefectComment.defect_id == Defect.id, DefectComment.is_deleted.is_(False))", viewonly=True,
    )
    attachments: Mapped[list["DefectAttachment"]] = relationship(
        back_populates="defect",
        primaryjoin="and_(DefectAttachment.defect_id == Defect.id, DefectAttachment.is_deleted.is_(False), DefectAttachment.comment_id.is_(None))",
        viewonly=True,
    )

    __table_args__ = (
        Index("ix_defects_project_status", "project_id", "status_id"),
        Index("ix_defects_priority", "priority_id"),
        Index("ix_defects_developer", "assigned_developer_id"),
        Index("ix_defects_tester", "assigned_tester_id"),
        Index("ix_defects_created_at", "created_at"),
    )


class DefectComment(TimestampMixin, Base):
    __tablename__ = "defect_comments"

    id: Mapped[int] = mapped_column(primary_key=True)
    defect_id: Mapped[int] = mapped_column(ForeignKey("defects.id", ondelete="CASCADE"), index=True, nullable=False)
    author_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    parent_id: Mapped[int | None] = mapped_column(ForeignKey("defect_comments.id", ondelete="SET NULL"), index=True)
    body: Mapped[str] = mapped_column(Text, nullable=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    defect: Mapped[Defect] = relationship(back_populates="comments")
    author = relationship("User", foreign_keys=[author_id], lazy="joined")
    attachments: Mapped[list["DefectAttachment"]] = relationship(
        order_by="DefectAttachment.created_at",
        primaryjoin="and_(DefectAttachment.comment_id == DefectComment.id, DefectAttachment.is_deleted.is_(False))",
        viewonly=True,
    )


class DefectAttachment(Base):
    __tablename__ = "defect_attachments"

    id: Mapped[int] = mapped_column(primary_key=True)
    defect_id: Mapped[int] = mapped_column(ForeignKey("defects.id", ondelete="CASCADE"), index=True, nullable=False)
    comment_id: Mapped[int | None] = mapped_column(ForeignKey("defect_comments.id", ondelete="CASCADE"), index=True)
    file_name: Mapped[str] = mapped_column(String(255), nullable=False)
    stored_path: Mapped[str] = mapped_column(String(500), nullable=False)
    content_type: Mapped[str] = mapped_column(String(100), nullable=False)
    size_bytes: Mapped[int] = mapped_column(BigInteger, nullable=False)
    file_data: Mapped[bytes | None] = mapped_column(LargeBinary, nullable=True)
    uploaded_by_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    deleted_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    deleted_by_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))

    defect: Mapped[Defect] = relationship(back_populates="attachments")


class DefectHistory(Base):
    """Permanent audit trail. Rows are only ever inserted, never updated or deleted by the app."""

    __tablename__ = "defect_history"

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    defect_id: Mapped[int | None] = mapped_column(ForeignKey("defects.id", ondelete="CASCADE"))
    # Set for project-level events (project deleted/restored); defect events take the project from the defect.
    project_id: Mapped[int | None] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"))
    actor_id: Mapped[int | None] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"))
    action: Mapped[str] = mapped_column(String(40), nullable=False)  # CREATED, STATUS_CHANGED, COMMENTED ...
    field_name: Mapped[str | None] = mapped_column(String(60))
    old_value: Mapped[str | None] = mapped_column(Text)
    new_value: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    actor = relationship("User", lazy="joined")

    __table_args__ = (
        Index("ix_defect_history_defect_time", "defect_id", "created_at"),
        Index("ix_defect_history_project", "project_id"),
        Index("ix_defect_history_actor", "actor_id"),
        Index("ix_defect_history_action", "action"),
    )


class RetestRecord(Base):
    __tablename__ = "retest_records"

    id: Mapped[int] = mapped_column(primary_key=True)
    defect_id: Mapped[int] = mapped_column(ForeignKey("defects.id", ondelete="CASCADE"), index=True, nullable=False)
    tester_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)
    result: Mapped[str] = mapped_column(String(10), nullable=False)
    comments: Mapped[str] = mapped_column(Text, nullable=False)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now(), nullable=False)

    tester = relationship("User", lazy="joined")

    __table_args__ = (CheckConstraint("result IN ('PASS', 'ACCEPT', 'FAIL')", name="ck_retest_result"),)
