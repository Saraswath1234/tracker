from fastapi import APIRouter, Depends, File, Form, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user
from app.models import User
from app.schemas.client_defect import ClientDefectIn, ClientDefectOut, ClientDefectUpdate
from app.schemas.common import Message
from app.services import client_defect_service as svc

router = APIRouter(prefix="/api/client-defects", tags=["client-defects"])


@router.get("", response_model=list[ClientDefectOut])
def list_items(
    project_id: int | None = None,
    search: str | None = None,
    status: str | None = None,
    priority: str | None = None,
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    return svc.list_client_defects(db, user, project_id=project_id, search=search, status=status, priority=priority)


@router.post("", response_model=ClientDefectOut, status_code=201)
def create(body: ClientDefectIn, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.create_client_defect(db, user, body)


@router.post("/import")
async def import_document(
    file: UploadFile = File(...),
    project_id: int = Form(...),
    db: Session = Depends(get_db),
    user: User = Depends(get_current_user),
):
    content = await file.read()
    return svc.import_client_defects(db, user, project_id=project_id, file_bytes=content, filename=file.filename or "document.docx")


@router.patch("/{item_id}", response_model=ClientDefectOut)
def update(item_id: int, body: ClientDefectUpdate, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.update_client_defect(db, user, item_id, body)


@router.post("/{item_id}/promote", response_model=ClientDefectOut)
def promote(item_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return svc.promote_to_defect(db, user, item_id)


@router.delete("/{item_id}", response_model=Message)
def delete(item_id: int, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    svc.delete_client_defect(db, user, item_id)
    return Message(message="Client defect deleted.")


@router.get("/{item_id}/screenshots/{file_name}")
def screenshot(item_id: int, file_name: str, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    path = svc.get_screenshot_path(db, user, item_id, file_name)
    return FileResponse(path)
