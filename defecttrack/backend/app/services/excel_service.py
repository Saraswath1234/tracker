"""Excel export (reports, defect lists) and defect import, using OpenPyXL."""

from datetime import datetime
from io import BytesIO
from pathlib import Path

from fastapi import HTTPException
from openpyxl import Workbook, load_workbook
from openpyxl.drawing.image import Image as XLImage
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from PIL import Image as PILImage
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Defect, Priority, Project, User
from app.schemas.defect import DefectCreate
from app.services import defect_service
from app.services.project_access import accessible_project_ids

HEADER_FILL = PatternFill("solid", fgColor="15233F")
HEADER_FONT = Font(bold=True, color="FFFFFF")


def _local(dt: datetime | None) -> str:
    return dt.astimezone().strftime("%Y-%m-%d %H:%M") if dt else ""


def _sheet(wb: Workbook, title: str, headers: list[str], rows: list[list], first: bool = False):
    ws = wb.active if first else wb.create_sheet()
    ws.title = title[:31]
    ws.append(headers)
    for c in ws[1]:
        c.fill, c.font, c.alignment = HEADER_FILL, HEADER_FONT, Alignment(vertical="center")
    for r in rows:
        ws.append(r)
    for i, h in enumerate(headers, 1):
        width = max([len(str(h))] + [len(str(r[i - 1])) for r in rows if i - 1 < len(r) and r[i - 1] is not None] or [10])
        ws.column_dimensions[get_column_letter(i)].width = min(max(width + 2, 10), 60)
    ws.freeze_panes = "A2"
    if rows:
        ws.auto_filter.ref = ws.dimensions
    return ws


def _bytes(wb: Workbook) -> bytes:
    buf = BytesIO()
    wb.save(buf)
    return buf.getvalue()


DEFECT_HEADERS = ["Defect ID", "Project", "Module", "Summary", "Priority", "Status", "Developer",
                  "Tester", "Created By", "Environment", "Created", "Updated", "Fixed", "Closed", "Defect age days"]


def _defect_row(d: Defect) -> list:
    days, _ = defect_service._age(d)
    return [d.defect_code, d.project.code, d.module_name or "", d.summary, d.priority.name, d.status.name,
            d.developer_name or "", d.tester_name or "",
            d.created_by.full_name, d.environment or "", _local(d.created_at), _local(d.updated_at), _local(d.fixed_at),
            _local(d.closed_at), days]


def _resolve_attachment_path(stored_path: str) -> Path | None:
    p = Path(stored_path)
    if p.is_file():
        return p
    upload_dir = Path(get_settings().upload_dir)
    for candidate in (upload_dir.parent / p, upload_dir / p.name):
        if candidate.is_file():
            return candidate
    if "uploads" in p.parts:
        idx = p.parts.index("uploads")
        candidate = upload_dir / Path(*p.parts[idx + 1:])
        if candidate.is_file():
            return candidate
    return None


def _excel_image(path: Path, max_w: int = 160, max_h: int = 90) -> XLImage | None:
    try:
        with PILImage.open(path) as img:
            if img.mode not in ("RGB", "RGBA"):
                img = img.convert("RGBA")
            img.thumbnail((max_w, max_h))
            buf = BytesIO()
            img.save(buf, format="PNG")
            buf.seek(0)
            return XLImage(buf)
    except Exception:
        return None


def _defects_sheet(wb: Workbook, title: str, defects: list[Defect], first: bool = False):
    max_shots = max((len(d.attachments) for d in defects), default=0)
    shot_cols = max(max_shots, 1)
    shot_headers = ["Screenshots"] if shot_cols == 1 else [f"Screenshot {i}" for i in range(1, shot_cols + 1)]
    headers = DEFECT_HEADERS + shot_headers

    rows = []
    embedded = []
    base_col = len(DEFECT_HEADERS) + 1
    for r_idx, d in enumerate(defects, start=2):
        base = _defect_row(d)
        cells = []
        row_has_img = False
        for idx in range(shot_cols):
            if idx < len(d.attachments):
                att = d.attachments[idx]
                path = _resolve_attachment_path(att.stored_path)
                xl_img = _excel_image(path) if path else None
                if xl_img is not None:
                    embedded.append((f"{get_column_letter(base_col + idx)}{r_idx}", xl_img))
                    cells.append("")
                    row_has_img = True
                else:
                    cells.append(att.file_name)
            else:
                cells.append("" if d.attachments or idx > 0 else "—")
        rows.append((base + cells, row_has_img))

    ws = _sheet(wb, title, headers, [r for r, _ in rows], first=first)
    for col_idx in range(base_col, base_col + shot_cols):
        ws.column_dimensions[get_column_letter(col_idx)].width = 25
    for r_idx, (_, has_img) in enumerate(rows, start=2):
        if has_img:
            ws.row_dimensions[r_idx].height = 75
            for c in ws[r_idx]:
                c.alignment = Alignment(vertical="center")
    for anchor, xl_img in embedded:
        ws.add_image(xl_img, anchor)
    return ws


def export_defects(defects: list[Defect]) -> bytes:
    wb = Workbook()
    _defects_sheet(wb, "Defects", defects, first=True)
    return _bytes(wb)


def export_report(report: dict, defects: list[Defect], filters_label: str) -> bytes:
    wb = Workbook()
    s = report["summary"]
    _sheet(wb, "Summary", ["Metric", "Value"], [
        ["Filters", filters_label], ["Generated", datetime.now().strftime("%Y-%m-%d %H:%M")],
        ["Total defects", s["total"]], ["Open (not closed)", s["open"]], ["Closed", s["closed"]],
        ["Currently reopened", s["reopened"]], ["Reopened at least once", s["ever_reopened"]],
        ["Pending retest", s["pending_retest"]], ["Past SLA", s["sla_breached"]],
        ["Average days to close", s["avg_resolution_days"] if s["avg_resolution_days"] is not None else "—"],
    ], first=True)
    _sheet(wb, "By Priority", ["Priority", "SLA days", "Total", "Open", "Closed"],
           [[r["name"], r["sla_days"], r["total"], r["open"], r["closed"]] for r in report["by_priority"]])
    _sheet(wb, "By Status", ["Status", "Total"], [[r["name"], r["total"]] for r in report["by_status"]])
    _sheet(wb, "By Project", ["Project", "Total", "Open", "Closed"],
           [[r["name"], r["total"], r["open"], r["closed"]] for r in report["by_project"]])
    _sheet(wb, "By Developer", ["Developer", "Total", "Open", "Ready for Retest", "Closed", "Times Reopened"],
           [[r["name"], r["total"], r["open"], r["ready_for_retest"], r["closed"], r["times_reopened"]] for r in report["by_developer"]])
    _sheet(wb, "By Tester", ["Tester", "Logged", "Assigned", "Retests Passed", "Retests Failed"],
           [[r["name"], r["logged"], r["assigned"], r["retests_passed"], r["retests_failed"]] for r in report["by_tester"]])
    pr = report["priorities"]
    _sheet(wb, "Aging (open)", ["Age", "Total"] + pr, [[r["bucket"], r["total"]] + [r.get(p, 0) for p in pr] for r in report["aging"]])
    _sheet(wb, "Pending Retest", ["Defect ID", "Project", "Summary", "Priority", "Developer", "Fixed", "Previous Failures"],
           [[r["defect_code"], r["project"]["code"], r["summary"], r["priority"]["name"],
             r["developer_name"] or "", (r["fixed_at"] or "")[:16].replace("T", " "),
             r["previous_failures"]] for r in report["pending_retest"]])
    _defects_sheet(wb, "All Defects", defects)
    return _bytes(wb)


IMPORT_HEADERS = ["Project Code", "Module", "Summary", "Description",
                  "Priority", "Environment", "Application URL", "Developer Name", "Tester Name"]


def get_import_project(db: Session, user: User, project_id: int) -> Project:
    p = db.get(Project, project_id)
    ids = accessible_project_ids(db, user)
    if p is None or p.is_deleted or (ids is not None and p.id not in ids):
        raise HTTPException(404, "Project not found.")
    return p


def import_template(project: Project | None = None) -> bytes:
    wb = Workbook()
    code = project.code if project else "CAG"
    _sheet(wb, "Defects", IMPORT_HEADERS, [[
        code, "Login", "Login button unresponsive on Safari", "Clicking Login does nothing.",
        "High", "QA", "https://qa.example.com/login", "", "Varsha"]], first=True)
    ws = wb.create_sheet("Instructions")
    for line in [
        "Fill one defect per row on the Defects sheet. Delete the example row first.",
        "Required: Project Code, Module, Summary, Description,",
        "Priority (by name), Environment and Tester Name. Module, Developer Name and Tester Name are typed freely.",
        f"All rows must belong to project {code}." if project else "Developer Name is optional.",
        "If any row has a problem, nothing is imported and you get a list of rows to fix.",
    ]:
        ws.append([line])
    ws.column_dimensions["A"].width = 110
    return _bytes(wb)


def import_defects(db: Session, user: User, content: bytes, project_id: int | None = None) -> dict:
    selected_project = get_import_project(db, user, project_id) if project_id is not None else None
    try:
        wb = load_workbook(BytesIO(content), read_only=True, data_only=True)
    except Exception:
        raise HTTPException(422, "This file isn't a readable .xlsx workbook.")
    ws = wb["Defects"] if "Defects" in wb.sheetnames else wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        raise HTTPException(422, "The workbook is empty.")
    header = [str(h).strip() if h is not None else "" for h in rows[0]]
    missing = [h for h in IMPORT_HEADERS if h not in header]
    if missing:
        raise HTTPException(422, f"Missing columns: {', '.join(missing)}. Download the template to see the expected layout.")
    idx = {h: header.index(h) for h in IMPORT_HEADERS}

    projects = {p.code.upper(): p for p in db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique()}
    priorities = {p.name.lower(): p for p in db.scalars(select(Priority).where(Priority.is_active))}
    errors, payloads = [], []
    for n, raw in enumerate(rows[1:], start=2):
        val = lambda h: (str(raw[idx[h]]).strip() if idx[h] < len(raw) and raw[idx[h]] is not None else "")
        if not any(val(h) for h in IMPORT_HEADERS):
            continue
        row_err = []
        raw_code = val("Project Code").upper()
        if selected_project is not None:
            if raw_code and raw_code != selected_project.code.upper():
                row_err.append(f"project code '{val('Project Code')}' does not match selected project '{selected_project.code}'")
            project = selected_project
        else:
            project = projects.get(raw_code)
            if not project:
                row_err.append(f"unknown project code '{val('Project Code')}'")
        priority = priorities.get(val("Priority").lower())
        if not priority:
            row_err.append(f"unknown priority '{val('Priority')}'")
        if row_err:
            errors.append({"row": n, "errors": row_err})
            continue
        try:
            payloads.append((n, DefectCreate(
                project_id=project.id, module_name=val("Module") or None, summary=val("Summary"), description=val("Description"),
                priority_id=priority.id, environment=val("Environment"),
                application_url=val("Application URL") or None,
                developer_name=val("Developer Name") or None, tester_name=val("Tester Name") or None)))
        except Exception as exc:
            errors.append({"row": n, "errors": [str(e.get("msg", e)) for e in getattr(exc, "errors", lambda: [exc])()]})

    if not payloads and not errors:
        raise HTTPException(422, "No defect rows found below the header.")

    created = []
    if not errors:
        for n, body in payloads:
            try:
                created.append(defect_service.create_defect(db, user, body, commit=False))
            except HTTPException as exc:
                detail = exc.detail if isinstance(exc.detail, str) else "; ".join(d["msg"] for d in exc.detail)
                errors.append({"row": n, "errors": [detail]})
    if errors:
        db.rollback()
        return {"created": 0, "errors": errors}
    db.commit()
    return {"created": len(created), "codes": [d.defect_code for d in created], "errors": []}
