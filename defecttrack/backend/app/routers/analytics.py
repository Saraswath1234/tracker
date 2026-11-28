from datetime import date, timedelta

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy import desc
from sqlalchemy.orm import Session

from app.database.session import get_db
from app.middleware.auth import get_current_user, require_permission
from app.models import Defect, Project, User
from app.services import activity_service, analytics_service, excel_service
from app.services.defect_service import filtered_query
from app.utilities.permissions import ACTIVITY_VIEW, REPORTS_VIEW

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/dashboard")
def dashboard(project_id: int | None = None, db: Session = Depends(get_db), user: User = Depends(get_current_user)):
    return analytics_service.dashboard(db, user, project_id)


def report_filters(project_id: int | None = None, date_from: date | None = None, date_to: date | None = None) -> dict:
    return {"project_id": project_id, "date_from": date_from, "date_to": date_to + timedelta(days=1) if date_to else None,
            "_label": (date_from, date_to)}


@router.get("/reports")
def report(f: dict = Depends(report_filters), db: Session = Depends(get_db), user: User = Depends(require_permission(REPORTS_VIEW))):
    return analytics_service.report(db, user, f)


@router.get("/reports/export")
def export(f: dict = Depends(report_filters), db: Session = Depends(get_db), user: User = Depends(require_permission(REPORTS_VIEW))):
    data = analytics_service.report(db, user, f)
    defects = list(db.scalars(filtered_query(db, user, f).order_by(desc(Defect.id))).unique())
    project = db.get(Project, f["project_id"]) if f["project_id"] else None
    d_from, d_to = f["_label"]
    label = f"Project: {project.code if project else 'All'}; Created: {d_from or 'any'} to {d_to or 'any'}"
    body = excel_service.export_report(data, defects, label)
    name = f"defect-report-{project.code if project else 'all'}-{date.today()}.xlsx"
    return Response(body, media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
                    headers={"Content-Disposition": f'attachment; filename="{name}"'})


@router.get("/activity")
def activity(
    search: str | None = None, project_id: int | None = None, actor_id: int | None = None, action: str | None = None,
    date_from: date | None = None, date_to: date | None = None,
    page: int = Query(1, ge=1), page_size: int = Query(25, ge=5, le=100),
    db: Session = Depends(get_db), user: User = Depends(require_permission(ACTIVITY_VIEW)),
):
    f = {"search": search, "project_id": project_id, "actor_id": actor_id, "action": action,
         "date_from": date_from, "date_to": date_to + timedelta(days=1) if date_to else None}
    items, total = activity_service.list_activity(db, user, f, page, page_size)
    return {"items": items, "total": total, "page": page, "page_size": page_size}
