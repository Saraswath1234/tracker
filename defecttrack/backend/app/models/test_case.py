from datetime import datetime
from typing import Any, Optional

from sqlalchemy import Boolean, DateTime, ForeignKey, Integer, JSON, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class TestCaseWorkbook(TimestampMixin, Base):
    __tablename__ = "test_case_workbooks"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    filename: Mapped[str] = mapped_column(String(255), nullable=False)
    file_size: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    uploaded_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    sheets: Mapped[list["TestCaseSheet"]] = relationship(
        back_populates="workbook", cascade="all, delete-orphan"
    )


class TestCaseSheet(TimestampMixin, Base):
    __tablename__ = "test_case_sheets"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    workbook_id: Mapped[int] = mapped_column(ForeignKey("test_case_workbooks.id", ondelete="CASCADE"), nullable=False, index=True)
    project_id: Mapped[Optional[int]] = mapped_column(ForeignKey("projects.id", ondelete="SET NULL"), nullable=True, index=True)
    sheet_name: Mapped[str] = mapped_column(String(255), nullable=False, index=True)
    columns_json: Mapped[list[dict[str, Any]]] = mapped_column(JSON, nullable=False, default=list)
    row_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)
    field_mapping_json: Mapped[Optional[dict[str, Any]]] = mapped_column(JSON, nullable=True)

    workbook: Mapped["TestCaseWorkbook"] = relationship(back_populates="sheets")
    rows: Mapped[list["TestCaseRow"]] = relationship(
        back_populates="sheet", cascade="all, delete-orphan", order_by="TestCaseRow.row_index",
        primaryjoin="and_(TestCaseRow.sheet_id == TestCaseSheet.id, TestCaseRow.is_deleted.is_(False))",
    )


class TestCaseRow(TimestampMixin, Base):
    __tablename__ = "test_case_rows"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, index=True)
    sheet_id: Mapped[int] = mapped_column(ForeignKey("test_case_sheets.id", ondelete="CASCADE"), nullable=False, index=True)
    row_index: Mapped[int] = mapped_column(Integer, nullable=False, index=True)
    data_json: Mapped[dict[str, Any]] = mapped_column(JSON, nullable=False, default=dict)
    execution_status: Mapped[str] = mapped_column(String(32), nullable=False, default="Not Run")
    actual_result: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    comments: Mapped[Optional[str]] = mapped_column(Text, nullable=True)
    executed_by: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)
    executed_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    exec_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    pass_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    fail_count: Mapped[int] = mapped_column(Integer, nullable=False, default=0)
    first_execution_status: Mapped[Optional[str]] = mapped_column(String(32), nullable=True)
    linked_defect_id: Mapped[Optional[int]] = mapped_column(ForeignKey("defects.id", ondelete="SET NULL"), nullable=True, index=True)
    is_deleted: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False, index=True)
    deleted_at: Mapped[Optional[datetime]] = mapped_column(DateTime(timezone=True), nullable=True)
    deleted_by_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="SET NULL"), nullable=True)

    sheet: Mapped["TestCaseSheet"] = relationship(back_populates="rows")
