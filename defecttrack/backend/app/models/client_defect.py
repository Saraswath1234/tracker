from sqlalchemy import ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class ClientDefect(TimestampMixin, Base):
    __tablename__ = "client_defects"

    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True, nullable=False)
    client_code: Mapped[str] = mapped_column(String(32), unique=True, index=True, nullable=False)
    source_file: Mapped[str | None] = mapped_column(String(255))
    module_name: Mapped[str | None] = mapped_column(String(150))
    summary: Mapped[str] = mapped_column(String(255), nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    priority: Mapped[str] = mapped_column(String(32), default="Medium", nullable=False)
    severity: Mapped[str] = mapped_column(String(32), default="Medium", nullable=False)
    status: Mapped[str] = mapped_column(String(32), default="Open", nullable=False)
    release: Mapped[str | None] = mapped_column(String(64))
    reported_by: Mapped[str | None] = mapped_column(String(120))
    assigned_developer: Mapped[str | None] = mapped_column(String(120))
    comments: Mapped[str | None] = mapped_column(Text)
    screenshots_json: Mapped[list] = mapped_column(JSON, default=list, nullable=False)
    promoted_defect_id: Mapped[int | None] = mapped_column(ForeignKey("defects.id", ondelete="SET NULL"))
    created_by_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="RESTRICT"), nullable=False)

    project = relationship("Project", lazy="joined")
    created_by = relationship("User", foreign_keys=[created_by_id], lazy="joined")
    promoted_defect = relationship("Defect", foreign_keys=[promoted_defect_id], lazy="joined")
