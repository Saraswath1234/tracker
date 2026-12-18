from datetime import datetime
from typing import Any, Literal, Optional

from pydantic import BaseModel, Field


class SheetColumnDef(BaseModel):
    key: str
    label: str
    order: int


class SheetPreviewOut(BaseModel):
    sheet_name: str
    columns: list[SheetColumnDef]
    total_rows: int
    preview_rows: list[dict[str, Any]]


class WorkbookPreviewResponse(BaseModel):
    filename: str
    file_size: int
    sheets: list[SheetPreviewOut]


class SheetSummaryOut(BaseModel):
    id: int
    workbook_id: int
    workbook_filename: str
    project_id: Optional[int] = None
    sheet_name: str
    columns: list[SheetColumnDef]
    row_count: int
    version: int
    is_active: bool
    field_mapping: Optional[dict[str, Any]] = None
    pass_count: int = 0
    fail_count: int = 0
    not_run_count: int = 0
    created_at: datetime


class TestCaseRowOut(BaseModel):
    id: int
    sheet_id: int
    row_index: int
    data: dict[str, Any]
    execution_status: str
    actual_result: Optional[str] = None
    comments: Optional[str] = None
    executed_by: Optional[int] = None
    executed_at: Optional[datetime] = None
    exec_count: int = 0
    pass_count: int = 0
    fail_count: int = 0
    first_execution_status: Optional[str] = None
    linked_defect_id: Optional[int] = None
    linked_defect_code: Optional[str] = None


class SheetDetailResponse(BaseModel):
    sheet: SheetSummaryOut
    rows: list[TestCaseRowOut]
    total_rows: int


class FieldMappingUpdate(BaseModel):
    title_col: Optional[str] = None
    steps_col: Optional[str] = None
    expected_col: Optional[str] = None
    actual_col: Optional[str] = None
    status_col: Optional[str] = None


class ExecuteRowRequest(BaseModel):
    execution_status: Literal["Not Run", "No Run", "Pass", "Fail", "Hold", "Need to clarify"]
    actual_result: Optional[str] = None
    comments: Optional[str] = None
    project_id: Optional[int] = Field(default=None, description="Fallback project ID for defect creation if sheet has no project_id")


class RowDataPayload(BaseModel):
    data: dict[str, Any]
