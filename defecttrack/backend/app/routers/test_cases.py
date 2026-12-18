import json
from typing import Optional

from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user
from app.models.user import User
from app.schemas.test_case import (
    ExecuteRowRequest,
    FieldMappingUpdate,
    RowDataPayload,
    SheetDetailResponse,
    SheetSummaryOut,
    TestCaseRowOut,
    WorkbookPreviewResponse,
)
from app.services import test_case_service

def _require_non_developer(user: User = Depends(get_current_user)) -> User:
    if not user.is_admin and user.role and user.role.code == "DEVELOPER":
        raise HTTPException(403, "Developers do not have access to Test Cases.")
    return user


router = APIRouter(prefix="/api/test-cases", tags=["test-cases"])


@router.post("/preview", response_model=WorkbookPreviewResponse)
async def preview_workbook(
    file: UploadFile = File(...),
    _: User = Depends(_require_non_developer),
):
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(400, "Please upload a valid .xlsx or .xlsm Excel file.")
    content = await file.read()
    return test_case_service.parse_workbook_preview(content, file.filename)


@router.post("/import", response_model=list[SheetSummaryOut])
async def import_workbook(
    file: UploadFile = File(...),
    selected_sheets: str = Form(...),
    project_id: Optional[int] = Form(default=None),
    reimport_mode: str = Form(default="new_version"),
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_non_developer),
):
    if not file.filename or not file.filename.lower().endswith((".xlsx", ".xlsm")):
        raise HTTPException(400, "Please upload a valid .xlsx or .xlsm Excel file.")
    try:
        sheet_list = json.loads(selected_sheets)
        if not isinstance(sheet_list, list):
            raise ValueError
    except ValueError as exc:
        raise HTTPException(400, "selected_sheets must be a JSON array of sheet names.") from exc

    content = await file.read()
    return test_case_service.import_selected_sheets(
        db,
        file_bytes=content,
        filename=file.filename,
        selected_sheets=sheet_list,
        user=current_user,
        project_id=project_id,
        reimport_mode=reimport_mode,
    )


@router.get("/metrics")
def get_metrics(
    project_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(get_current_user),
):
    return test_case_service.get_test_case_metrics(db, project_id=project_id)


@router.get("/rtm")
def get_rtm(
    project_id: Optional[int] = None,
    release: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.get_rtm(db, project_id=project_id, release=release)


class RtmReleaseUpdate(BaseModel):
    release: str = ""
    project_id: Optional[int] = None
    requirement: Optional[str] = None
    row_id: Optional[int] = None
    apply_all: bool = False


@router.put("/rtm/release")
def update_rtm_release(
    body: RtmReleaseUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    updated = test_case_service.assign_rtm_release(
        db,
        release=body.release,
        project_id=body.project_id,
        requirement=body.requirement,
        row_id=body.row_id,
        apply_all=body.apply_all,
    )
    return {"updated": updated}


@router.get("/rtm/export")
def export_rtm(
    project_id: Optional[int] = None,
    release: Optional[str] = None,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    data = test_case_service.export_rtm_excel(db, project_id=project_id, release=release)
    return Response(
        content=data,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": 'attachment; filename="rtm-traceability-matrix.xlsx"'},
    )


@router.get("/sheets", response_model=list[SheetSummaryOut])
def list_imported_sheets(
    project_id: Optional[int] = None,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.list_sheets(db, project_id=project_id)


@router.delete("/projects/{project_id}")
def delete_project_test_cases(
    project_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    test_case_service.delete_project_test_cases(db, project_id)
    return {"deleted": True}


@router.get("/sheets/{sheet_id}", response_model=SheetDetailResponse)
def get_imported_sheet(
    sheet_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.get_sheet_detail(db, sheet_id)


@router.put("/sheets/{sheet_id}/mapping", response_model=SheetSummaryOut)
def update_sheet_mapping(
    sheet_id: int,
    payload: FieldMappingUpdate,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.update_field_mapping(db, sheet_id, payload.model_dump())


@router.post("/rows/{row_id}/execute", response_model=TestCaseRowOut)
def execute_row(
    row_id: int,
    payload: ExecuteRowRequest,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_non_developer),
):
    return test_case_service.execute_test_case_row(
        db,
        row_id=row_id,
        execution_status=payload.execution_status,
        actual_result=payload.actual_result,
        comments=payload.comments,
        user=current_user,
        fallback_project_id=payload.project_id,
    )


@router.post("/sheets/{sheet_id}/rows", response_model=TestCaseRowOut)
def add_row(
    sheet_id: int,
    payload: RowDataPayload,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.add_sheet_row(db, sheet_id, payload.data)


@router.get("/rows/{row_id}")
def get_row(
    row_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.get_row_detail(db, row_id)


@router.put("/rows/{row_id}", response_model=TestCaseRowOut)
def update_row(
    row_id: int,
    payload: RowDataPayload,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_non_developer),
):
    return test_case_service.update_sheet_row(db, row_id, payload.data, user=current_user)


@router.delete("/rows/{row_id}")
def delete_row(
    row_id: int,
    db: Session = Depends(get_db),
    current_user: User = Depends(_require_non_developer),
):
    test_case_service.delete_sheet_row(db, row_id, user=current_user)
    return {"deleted": True}


@router.get("/deleted")
def list_deleted_rows(
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.list_deleted_rows(db)


@router.post("/rows/{row_id}/restore")
def restore_row(
    row_id: int,
    db: Session = Depends(get_db),
    _: User = Depends(_require_non_developer),
):
    return test_case_service.restore_sheet_row(db, row_id)
