import json
from datetime import date, timedelta
from pathlib import Path

from fastapi import APIRouter, Depends, File, Form, HTTPException, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user, require_permission
from app.models import User
from app.schemas.common import Message
from app.schemas.defect import (
    AttachmentOut, CommentIn, CommentOut, DefectCreate, DefectDetail, DefectPage, DefectUpdate, DeletedDefect,
    PendingRetestItem, RetestIn, TransitionIn,
)
from app.services import defect_service as svc
from app.services import excel_service, notification_service
from app.utilities.permissions import DEFECTS_CREATE, DEFECTS_RETEST

router = APIRouter(prefix="/api", tags=["defects"])
XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"


def list_filters(
    search: str | None = None, project_id: int | None = None, module: str | None = None,
    priority_id: int | None = None, severity: str | None = None, testing_phase: str | None = None,
    rca: str | None = None, source: str | None = None,
    status_id: str | None = None, developer: str | None = None,
    tester: str | None = None, date_from: date | None = None, date_to: date | None = None,
    open_only: bool = False, only_new: bool = False,
) -> dict:
    return {"search": search, "project_id": project_id, "module": module, "priority_id": priority_id, "severity": severity,
            "testing_phase": testing_phase, "rca": rca, "source": source, "status_id": status_id, "developer": developer, "tester": tester,
            "open_only": open_only, "only_new": only_new,
            "date_from": date_from, "date_to": date_to + timedelta(days=1) if date_to else None}


def xlsx(data: bytes, name: str) -> Response:
    return Response(data, media_type=XLSX, headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/defects", response_model=DefectPage)
def list_defects(
    filters: dict = Depends(list_filters), sort: str = "updated_at", order: str = Query("desc", pattern="^(asc|desc)$"),
    page: int = Query(1, ge=1), page_size: int = Query(20, ge=5, le=100),
    db: Session = Depends(get_db), user: User = Depends(get_current_user),
):
    items, total = svc.list_defects(db, user, filters, sort, order, page, page_size)
    return DefectPage(items=items, total=total, page=page, page_size=page_size)


@router.get("/defects/export")
def export_defects(filters: dict = Depends(list_filters), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    from sqlalchemy import desc

    from app.models import Defect, Project
    defects = list(db.scalars(svc.filtered_query(db, user, filters).order_by(desc(Defect.id))).unique())
    project = db.get(Project, filters["project_id"]) if filters.get("project_id") else None
    prefix = f"{project.code.lower()}-" if project else ""
    return xlsx(excel_service.export_defects(defects), f"{prefix}defects-{date.today()}.xlsx")


@router.get("/defects/import-template")
def import_template(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_permission(DEFECTS_CREATE))):
    project = excel_service.get_import_project(db, user, project_id) if project_id is not None else None
    prefix = f"{project.code.lower()}-" if project else ""
    return xlsx(excel_service.import_template(project), f"{prefix}defect-import-template.xlsx")


@router.post("/defects/import")
async def import_defects(
    project_id: int | None = None,
    source: str = "QA",
    file: UploadFile = File(...),
    db: Session = Depends(get_db),
    user: User = Depends(require_permission(DEFECTS_CREATE)),
):
    fname = (file.filename or "").lower()
    raw = await file.read()
    if fname.endswith(".docx"):
        return excel_service.import_word_defects(db, user, raw, project_id=project_id, source="CLIENT")
    if fname.endswith(".xlsx"):
        return excel_service.import_defects(db, user, raw, project_id=project_id, source=source)
    raise HTTPException(422, "Upload an .xlsx or .docx file.")


@router.get("/defects/pending-retest", response_model=list[PendingRetestItem])
def pending(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(require_permission(DEFECTS_RETEST))):
    return svc.pending_retest(db, user, project_id)


@router.get("/defects/deleted", response_model=list[DeletedDefect])
def deleted(db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.deleted_defects(db, user)


@router.get("/defects/tester-names", response_model=list[str])
def tester_names(db: Session = Depends(get_db), _: User = Depends(get_current_user)):
    """Suggestions for the Tester Name field: active testers. Any other name can still be typed."""
    from app.services.user_service import list_users
    return [u.full_name for u in list_users(db, include_inactive=False, role_code="TESTER")]


@router.get("/defects/by-code/{code}", response_model=DefectDetail)
def by_code(code: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    d = svc.get_by_code(db, user, code)
    notification_service.mark_defect_read(db, user, d.id)
    return svc.detail(db, user, d)


@router.post("/defects", response_model=DefectDetail, status_code=201)
def create(body: DefectCreate, db: Session = Depends(get_db), user: User = Depends(require_permission(DEFECTS_CREATE))):
    return svc.detail(db, user, svc.create_defect(db, user, body))


@router.get("/defects/{defect_id}", response_model=DefectDetail)
def get(defect_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    d = svc.get_defect(db, user, defect_id)
    notification_service.mark_defect_read(db, user, d.id)
    return svc.detail(db, user, d)


@router.patch("/defects/{defect_id}", response_model=DefectDetail)
def update(defect_id: int, body: DefectUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.detail(db, user, svc.update_defect(db, user, defect_id, body))


@router.delete("/defects/{defect_id}", response_model=Message)
def delete(defect_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    svc.delete_defect(db, user, defect_id)
    return Message(message="Defect deleted. An admin can restore it from Settings → Deleted records.")


@router.post("/defects/{defect_id}/restore", response_model=Message)
def restore(defect_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    d = svc.restore_defect(db, user, defect_id)
    return Message(message=f"{d.defect_code} restored.")


@router.delete("/comments/{comment_id}", response_model=Message)
def delete_comment(comment_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    svc.delete_comment(db, user, comment_id)
    return Message(message="Comment deleted.")


@router.post("/defects/{defect_id}/transition", response_model=DefectDetail)
def transition(defect_id: int, body: TransitionIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.detail(db, user, svc.transition(db, user, defect_id, body.to_status_id, body.comment))


@router.post("/defects/{defect_id}/retest", response_model=DefectDetail)
def retest(defect_id: int, body: RetestIn, db: Session = Depends(get_db), user: User = Depends(require_permission(DEFECTS_RETEST))):
    return svc.detail(db, user, svc.retest(db, user, defect_id, body.result, body.comments))


@router.post("/defects/{defect_id}/retest/upload", response_model=DefectDetail)
def retest_with_files(
    defect_id: int,
    result: str = Form(...),
    comments: str = Form(...),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
    user: User = Depends(require_permission(DEFECTS_RETEST)),
):
    if result not in ("PASS", "ACCEPT", "FAIL"):
        raise HTTPException(422, "Invalid retest result.")
    if not comments.strip():
        raise HTTPException(422, "Comments are required.")
    if len(files) > 10:
        raise HTTPException(422, "Attach up to 10 evidence files at a time.")
    return svc.detail(db, user, svc.retest(db, user, defect_id, result, comments.strip(), files=files))


@router.post("/defects/{defect_id}/comments", response_model=CommentOut, status_code=201)
def comment(defect_id: int, body: CommentIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.add_comment(db, user, defect_id, body.body, parent_id=body.parent_id, mention_ids=body.mention_ids)


@router.post("/defects/{defect_id}/comments/upload", response_model=CommentOut, status_code=201)
def comment_with_files(
    defect_id: int,
    body: str = Form(""),
    parent_id: int | None = Form(None),
    mention_ids: str = Form(""),
    files: list[UploadFile] = File(default=[]),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    if len(files) > 10:
        raise HTTPException(422, "Attach up to 10 files at a time.")
    parsed_mentions: list[int] = []
    if mention_ids.strip():
        try:
            raw = json.loads(mention_ids)
            if isinstance(raw, list):
                parsed_mentions = [int(x) for x in raw]
        except Exception:
            parsed_mentions = [int(x) for x in mention_ids.split(",") if x.strip().isdigit()]
    return svc.add_comment_with_files(db, user, defect_id, body, files, parent_id=parent_id, mention_ids=parsed_mentions)


@router.post("/defects/{defect_id}/attachments", response_model=list[AttachmentOut], status_code=201)
def upload(defect_id: int, files: list[UploadFile] = File(...), db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    if len(files) > 10:
        raise HTTPException(422, "Upload up to 10 screenshots at a time.")
    return svc.add_attachments(db, user, defect_id, files)


@router.get("/attachments/{attachment_id}")
def download(attachment_id: int, download: bool = False, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    a = svc.get_attachment(db, user, attachment_id)
    disposition = "attachment" if download else "inline"
    if a.file_data is not None:
        safe_name = (a.file_name or "attachment").replace('"', "_")
        return Response(
            content=a.file_data,
            media_type=a.content_type,
            headers={"Content-Disposition": f'{disposition}; filename="{safe_name}"'},
        )
    if not Path(a.stored_path).exists():
        raise HTTPException(404, "The file is missing from storage.")
    return FileResponse(a.stored_path, media_type=a.content_type, filename=a.file_name, content_disposition_type=disposition)


@router.delete("/attachments/{attachment_id}", response_model=Message)
def remove(attachment_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    svc.delete_attachment(db, user, attachment_id)
    return Message(message="Screenshot removed.")
