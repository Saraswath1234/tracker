"""Excel export (reports, defect lists) and defect import, using OpenPyXL."""

from datetime import datetime, timezone
from io import BytesIO
from pathlib import Path
import uuid

from fastapi import HTTPException
from openpyxl import Workbook, load_workbook
from openpyxl.drawing.image import Image as XLImage
from openpyxl.styles import Alignment, Font, PatternFill
from openpyxl.utils import get_column_letter
from PIL import Image as PILImage
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Defect, DefectAttachment, Priority, Project, Status, User
from app.schemas.defect import DefectCreate
from app.services import defect_service, history_service
from app.services.project_access import accessible_project_ids
from app.services.settings_service import get_setting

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


DEFECT_HEADERS = [
    "Defect ID", "Project", "Module", "Summary", "Description",
    "Priority", "Status", "Developer", "Tester", "Created By",
    "Environment", "Application URL", "Created", "Updated", "Fixed", "Closed",
    "Defect age days",
]


def _defect_row(d: Defect) -> list:
    days, _ = defect_service._age(d)
    return [
        d.defect_code, d.project.code, d.module_name or "", d.summary, d.description or "",
        d.priority.name, d.status.name, d.developer_name or "", d.tester_name or "",
        d.created_by.full_name, d.environment or "", d.application_url or "",
        _local(d.created_at), _local(d.updated_at), _local(d.fixed_at), _local(d.closed_at),
        days,
    ]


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
    active_atts = [[a for a in d.attachments if not a.is_deleted] for d in defects]
    max_shots = max((len(atts) for atts in active_atts), default=0)
    shot_cols = max(max_shots, 1)
    shot_headers = ["Screenshots"] if shot_cols == 1 else [f"Screenshot {i}" for i in range(1, shot_cols + 1)]
    headers = DEFECT_HEADERS + shot_headers

    rows = []
    embedded = []
    base_col = len(DEFECT_HEADERS) + 1
    for r_idx, (d, atts) in enumerate(zip(defects, active_atts), start=2):
        base = _defect_row(d)
        cells = []
        row_has_img = False
        for idx in range(shot_cols):
            if idx < len(atts):
                att = atts[idx]
                path = _resolve_attachment_path(att.stored_path)
                xl_img = _excel_image(path) if path else None
                if xl_img is not None:
                    embedded.append((f"{get_column_letter(base_col + idx)}{r_idx}", xl_img))
                    cells.append("")
                    row_has_img = True
                else:
                    cells.append(att.file_name)
            else:
                cells.append("" if atts or idx > 0 else "—")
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


def _summary_sheet(wb: Workbook, defects: list[Defect]) -> None:
    total = len(defects)
    closed_list = [d for d in defects if d.status.is_closed]
    open_list = [d for d in defects if not d.status.is_closed]
    reopened = sum(1 for d in defects if d.status.code == "REOPENED")
    pending_retest = sum(1 for d in defects if d.status.code == "READY_FOR_RETEST")
    sla_breached = sum(1 for d in open_list if defect_service._age(d)[1])
    durations = [
        (d.closed_at - d.created_at).total_seconds() / 86400
        for d in closed_list if d.closed_at and d.created_at
    ]
    avg_days = round(sum(durations) / len(durations), 1) if durations else "—"

    rows = [
        ["Generated", datetime.now().strftime("%Y-%m-%d %H:%M")],
        ["Total defects", total],
        ["Open (not closed)", len(open_list)],
        ["Closed", len(closed_list)],
        ["Currently reopened", reopened],
        ["Pending retest", pending_retest],
        ["Past SLA", sla_breached],
        ["Average days to close", avg_days],
        ["", ""],
        ["Status Breakdown", "Count"],
    ]
    status_counts: dict[str, tuple[int, int]] = {}
    for d in defects:
        order = d.status.sort_order
        prev = status_counts.get(d.status.name, (order, 0))
        status_counts[d.status.name] = (order, prev[1] + 1)
    for name, (_, count) in sorted(status_counts.items(), key=lambda x: x[1][0]):
        rows.append([name, count])

    ws = _sheet(wb, "Overall Defect Summary", ["Metric", "Value"], rows)
    # Highlight the subheader row ("Status Breakdown" / "Count")
    sub_row = 11
    for cell in ws[sub_row]:
        cell.fill, cell.font = HEADER_FILL, HEADER_FONT


def _open_by_priority_sheet(wb: Workbook, defects: list[Defect]) -> None:
    open_defects = sorted(
        [d for d in defects if not d.status.is_closed],
        key=lambda d: (d.priority.sort_order, -d.id),
    )
    prio_stats: dict[str, dict] = {}
    for d in open_defects:
        p = d.priority
        entry = prio_stats.setdefault(p.name, {"order": p.sort_order, "sla": p.sla_days, "open": 0, "breached": 0})
        entry["open"] += 1
        if defect_service._age(d)[1]:
            entry["breached"] += 1

    summary_rows = [
        [name, info["sla"], info["open"], info["breached"]]
        for name, info in sorted(prio_stats.items(), key=lambda x: x[1]["order"])
    ]
    ws = _sheet(wb, "Open Defects by Priority", ["Priority", "SLA days", "Open Count", "Past SLA"], summary_rows)

    detail_headers = [
        "Defect ID", "Project", "Module", "Summary", "Priority",
        "Status", "Developer", "Tester", "Environment", "Created", "Defect age days",
    ]
    start_row = len(summary_rows) + 3
    for col_idx, h in enumerate(detail_headers, 1):
        cell = ws.cell(row=start_row, column=col_idx, value=h)
        cell.fill, cell.font, cell.alignment = HEADER_FILL, HEADER_FONT, Alignment(vertical="center")

    for offset, d in enumerate(open_defects, start=1):
        days, _ = defect_service._age(d)
        row_vals = [
            d.defect_code, d.project.code, d.module_name or "", d.summary, d.priority.name,
            d.status.name, d.developer_name or "", d.tester_name or "",
            d.environment or "", _local(d.created_at), days,
        ]
        for col_idx, val in enumerate(row_vals, 1):
            ws.cell(row=start_row + offset, column=col_idx, value=val)

    for col_idx in range(1, len(detail_headers) + 1):
        max_len = max(
            [len(str(ws.cell(row=r, column=col_idx).value or "")) for r in range(1, start_row + len(open_defects) + 1)] or [10]
        )
        ws.column_dimensions[get_column_letter(col_idx)].width = min(max(max_len + 2, 10), 60)


def export_defects(defects: list[Defect]) -> bytes:
    wb = Workbook()
    _defects_sheet(wb, "Defects", defects, first=True)
    _summary_sheet(wb, defects)
    _open_by_priority_sheet(wb, defects)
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


IMPORT_TEMPLATE_HEADERS = DEFECT_HEADERS + ["Screenshots"]

# Maps canonical field -> accepted header names (exported format first, legacy template aliases second)
IMPORT_ALIASES = {
    "project": ["Project", "Project Code"],
    "module": ["Module"],
    "summary": ["Summary"],
    "description": ["Description"],
    "priority": ["Priority"],
    "status": ["Status"],
    "developer": ["Developer", "Developer Name"],
    "tester": ["Tester", "Tester Name"],
    "environment": ["Environment"],
    "application_url": ["Application URL"],
}
REQUIRED_IMPORT_FIELDS = ["project", "summary", "priority", "environment"]


def get_import_project(db: Session, user: User, project_id: int) -> Project:
    p = db.get(Project, project_id)
    ids = accessible_project_ids(db, user)
    if p is None or p.is_deleted or (ids is not None and p.id not in ids):
        raise HTTPException(404, "Project not found.")
    return p


def import_template(project: Project | None = None) -> bytes:
    wb = Workbook()
    code = project.code if project else "CAG"
    ws = _sheet(wb, "Defects", IMPORT_TEMPLATE_HEADERS, [[
        "", code, "Login", "Login button unresponsive on Safari", "Clicking Login does nothing.",
        "High", "Open", "", "Varsha", "", "QA", "https://qa.example.com/login", "", "", "", "", "", "—",
    ]], first=True)
    ws.column_dimensions[get_column_letter(len(IMPORT_TEMPLATE_HEADERS))].width = 25

    inst = wb.create_sheet("Instructions")
    for line in [
        "Fill one defect per row on the Defects sheet (or upload an exported DefectTrack Excel file directly).",
        "Delete the example row before importing.",
        "Required: Project, Summary, Description, Priority (by name), Environment, and Tester.",
        "Optional: Module, Status (defaults to Open), Developer, Application URL, and embedded Screenshots.",
        "Leave Defect ID, Created By, Created, Updated, Fixed, Closed, and Defect age days blank — they are generated automatically.",
        f"All rows must belong to project {code}." if project else "You can embed PNG/JPEG/GIF/WebP images in the Screenshots column.",
        "If any row has a problem, nothing is imported and you get a list of rows to fix.",
    ]:
        inst.append([line])
    inst.column_dimensions["A"].width = 110
    return _bytes(wb)


def _image_row_map(ws) -> dict[int, list[bytes]]:
    """Collect embedded images from worksheet keyed by 1-based row index."""
    by_row: dict[int, list[tuple[int, bytes]]] = {}
    for img in getattr(ws, "_images", []):
        anchor = getattr(img, "anchor", None)
        frm = getattr(anchor, "_from", None)
        if frm is None:
            continue
        row_1 = frm.row + 1
        col_1 = frm.col + 1
        try:
            data = img._data()
        except Exception:
            continue
        if data:
            by_row.setdefault(row_1, []).append((col_1, data))
    return {r: [d for _, d in sorted(items, key=lambda x: x[0])] for r, items in by_row.items()}


def _save_imported_images(db: Session, user: User, defect: Defect, images: list[bytes], rules: dict, written: list[Path]) -> int:
    if not images:
        return 0
    allowed = set(rules.get("allowed_types", ["image/png", "image/jpeg", "image/gif", "image/webp"]))
    max_bytes = int(rules.get("max_size_mb", 10)) * 1024 * 1024
    fmt_map = {
        "PNG": ("image/png", ".png"),
        "JPEG": ("image/jpeg", ".jpg"),
        "GIF": ("image/gif", ".gif"),
        "WEBP": ("image/webp", ".webp"),
    }
    folder = Path(get_settings().upload_dir) / str(defect.id)
    folder.mkdir(parents=True, exist_ok=True)
    count = 0
    for idx, raw_bytes in enumerate(images, start=1):
        if len(raw_bytes) > max_bytes:
            raise HTTPException(422, f"Embedded screenshot {idx} is larger than {rules.get('max_size_mb', 10)} MB.")
        try:
            with PILImage.open(BytesIO(raw_bytes)) as pil:
                fmt = (pil.format or "").upper()
                if fmt not in fmt_map:
                    buf = BytesIO()
                    pil.convert("RGBA").save(buf, format="PNG")
                    raw_bytes = buf.getvalue()
                    ctype, ext = "image/png", ".png"
                else:
                    ctype, ext = fmt_map[fmt]
        except Exception:
            continue
        if ctype not in allowed:
            continue
        path = folder / f"{uuid.uuid4().hex}{ext}"
        path.write_bytes(raw_bytes)
        written.append(path)
        name = f"screenshot_{idx}{ext}"
        db.add(DefectAttachment(
            defect_id=defect.id, file_name=name, stored_path=str(path),
            content_type=ctype, size_bytes=len(raw_bytes), uploaded_by_id=user.id,
        ))
        history_service.record(db, defect, user, "ATTACHMENT_ADDED", "Screenshot", None, name)
        count += 1
    return count


def import_defects(db: Session, user: User, content: bytes, project_id: int | None = None) -> dict:
    selected_project = get_import_project(db, user, project_id) if project_id is not None else None
    try:
        wb = load_workbook(BytesIO(content), read_only=False, data_only=True)
    except Exception:
        raise HTTPException(422, "This file isn't a readable .xlsx workbook.")
    ws = wb["Defects"] if "Defects" in wb.sheetnames else wb.worksheets[0]
    rows = list(ws.iter_rows(values_only=True))
    if not rows:
        raise HTTPException(422, "The workbook is empty.")

    header = [str(h).strip() if h is not None else "" for h in rows[0]]
    col_idx: dict[str, int] = {}
    for field, aliases in IMPORT_ALIASES.items():
        for alias in aliases:
            if alias in header:
                col_idx[field] = header.index(alias)
                break

    missing = [IMPORT_ALIASES[f][0] for f in REQUIRED_IMPORT_FIELDS if f not in col_idx]
    if missing:
        raise HTTPException(422, f"Missing columns: {', '.join(missing)}. Download the template or use an exported Defects sheet.")

    images_by_row = _image_row_map(ws)
    projects = {p.code.upper(): p for p in db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique()}
    priorities = {p.name.lower(): p for p in db.scalars(select(Priority).where(Priority.is_active))}
    statuses_by_name = {s.name.lower(): s for s in db.scalars(select(Status))}
    statuses_by_code = {s.code.upper(): s for s in statuses_by_name.values()}

    errors, payloads = [], []
    for n, raw in enumerate(rows[1:], start=2):
        val = lambda f: (str(raw[col_idx[f]]).strip() if f in col_idx and col_idx[f] < len(raw) and raw[col_idx[f]] is not None else "")
        if not any(val(f) for f in col_idx):
            continue
        row_err = []
        raw_code = val("project").upper()
        if selected_project is not None:
            if raw_code and raw_code != selected_project.code.upper():
                row_err.append(f"project '{val('project')}' does not match selected project '{selected_project.code}'")
            project = selected_project
        else:
            project = projects.get(raw_code)
            if not project:
                row_err.append(f"unknown project '{val('project')}'")

        priority = priorities.get(val("priority").lower())
        if not priority:
            row_err.append(f"unknown priority '{val('priority')}'")

        target_status = None
        raw_status = val("status")
        if raw_status:
            target_status = statuses_by_name.get(raw_status.lower()) or statuses_by_code.get(raw_status.upper())
            if not target_status:
                row_err.append(f"unknown status '{raw_status}'")

        if row_err:
            errors.append({"row": n, "errors": row_err})
            continue

        desc = val("description") if "description" in col_idx else val("summary")
        try:
            payloads.append((n, target_status, DefectCreate(
                project_id=project.id,
                module_name=val("module") or None,
                summary=val("summary"),
                description=desc,
                priority_id=priority.id,
                environment=val("environment"),
                application_url=val("application_url") or None,
                developer_name=val("developer") or None,
                tester_name=val("tester") or None,
            )))
        except Exception as exc:
            errors.append({"row": n, "errors": [str(e.get("msg", e)) for e in getattr(exc, "errors", lambda: [exc])()]})

    if not payloads and not errors:
        raise HTTPException(422, "No defect rows found below the header.")

    created = []
    written_files: list[Path] = []
    screenshots_imported = 0
    att_rules = get_setting(db, "attachments")
    if not errors:
        for n, target_status, body in payloads:
            try:
                d = defect_service.create_defect(db, user, body, commit=False)
                if target_status is not None and target_status.id != d.status_id:
                    d.status_id = target_status.id
                    ts = datetime.now(timezone.utc)
                    if target_status.code == "READY_FOR_RETEST":
                        d.fixed_at = ts
                    elif target_status.is_closed:
                        d.closed_at = ts
                screenshots_imported += _save_imported_images(
                    db, user, d, images_by_row.get(n, []), att_rules, written_files
                )
                created.append(d)
            except HTTPException as exc:
                detail = exc.detail if isinstance(exc.detail, str) else "; ".join(d["msg"] for d in exc.detail)
                errors.append({"row": n, "errors": [detail]})
    if errors:
        db.rollback()
        for p in written_files:
            p.unlink(missing_ok=True)
        return {"created": 0, "errors": errors}
    db.commit()
    return {
        "created": len(created),
        "codes": [d.defect_code for d in created],
        "screenshots_imported": screenshots_imported,
        "errors": [],
    }
