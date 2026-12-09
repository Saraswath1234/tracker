"""Client Defects service: manages client-reported issues and Word (.docx) / Excel imports."""

from io import BytesIO
from pathlib import Path
import re
import uuid

from docx import Document
from fastapi import HTTPException
from openpyxl import load_workbook
from sqlalchemy import desc, or_, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import ClientDefect, Priority, Project, User
from app.schemas.client_defect import ClientDefectIn, ClientDefectOut, ClientDefectUpdate
from app.schemas.defect import DefectCreate
from app.services import defect_service
from app.services.project_access import accessible_project_ids

BLIP_NS = "{http://schemas.openxmlformats.org/drawingml/2006/main}blip"
REL_EMBED = "{http://schemas.openxmlformats.org/officeDocument/2006/relationships}embed"


def _to_out(item: ClientDefect) -> ClientDefectOut:
    return ClientDefectOut(
        id=item.id,
        client_code=item.client_code,
        project=item.project,
        source_file=item.source_file,
        module_name=item.module_name,
        summary=item.summary,
        description=item.description,
        priority=item.priority,
        severity=item.severity,
        status=item.status,
        release=item.release,
        reported_by=item.reported_by,
        assigned_developer=item.assigned_developer,
        comments=item.comments,
        screenshots=list(item.screenshots_json or []),
        promoted_defect_id=item.promoted_defect_id,
        promoted_defect_code=item.promoted_defect.defect_code if item.promoted_defect and not item.promoted_defect.is_deleted else None,
        created_at=item.created_at,
        updated_at=item.updated_at,
    )


def _check_project(db: Session, user: User, project_id: int) -> Project:
    p = db.get(Project, project_id)
    ids = accessible_project_ids(db, user)
    if p is None or p.is_deleted or (ids is not None and p.id not in ids):
        raise HTTPException(404, "Project not found.")
    return p


def _next_client_code(db: Session, project: Project) -> str:
    prefix = f"{project.code}-CL-"
    existing = list(
        db.scalars(
            select(ClientDefect.client_code).where(ClientDefect.project_id == project.id)
        ).all()
    )
    max_num = 0
    for code in existing:
        if code and code.startswith(prefix):
            tail = code[len(prefix):]
            if tail.isdigit():
                max_num = max(max_num, int(tail))
    return f"{prefix}{max_num + 1:03d}"


def _extract_element_images(element, doc: Document) -> list[tuple[bytes, str]]:
    """Extract embedded images from a python-docx paragraph or table cell XML element."""
    images: list[tuple[bytes, str]] = []
    seen_rids: set[str] = set()
    for blip in element.iter(BLIP_NS):
        rid = blip.get(REL_EMBED)
        if not rid or rid in seen_rids:
            continue
        seen_rids.add(rid)
        part = doc.part.related_parts.get(rid)
        if part is None:
            continue
        ctype = getattr(part, "content_type", "image/png") or "image/png"
        ext = {
            "image/png": ".png",
            "image/jpeg": ".jpg",
            "image/jpg": ".jpg",
            "image/gif": ".gif",
            "image/webp": ".webp",
        }.get(ctype.lower(), ".png")
        images.append((part.blob, ext))
    return images


def _save_client_images(item_id: int, images: list[tuple[bytes, str]]) -> list[str]:
    if not images:
        return []
    folder = Path(get_settings().upload_dir) / "client_defects" / str(item_id)
    folder.mkdir(parents=True, exist_ok=True)
    saved_names: list[str] = []
    for raw, ext in images:
        name = f"{uuid.uuid4().hex}{ext}"
        (folder / name).write_bytes(raw)
        saved_names.append(name)
    return saved_names


def _norm_choice(val: str, valid: tuple[str, ...], default: str) -> str:
    low = (val or "").strip().lower()
    for item in valid:
        if item.lower() == low:
            return item
    return default


def _match_table_columns(headers: list[str]) -> dict[str, int]:
    """Match Word table header cells to canonical fields using exact then substring aliases."""
    aliases = {
        "ref": ("ref", "ref no", "id", "sl", "s.no", "sr", "#"),
        "module": ("module", "area", "section", "page", "sub-site", "subsite", "feature", "screen", "location", "component", "menu"),
        "summary": ("error", "issue", "defect", "bug", "observation", "finding", "problem", "what is wrong", "summary", "title", "point", "description", "details", "feedback", "item"),
        "description": ("description", "details", "steps", "expected result", "actual result", "repro", "notes"),
        "priority": ("priority",),
        "severity": ("severity", "impact", "rating", "level"),
        "status": ("status", "defect status", "state", "confirm"),
        "release": ("release", "target release"),
        "reported_by": ("reported by", "client", "reviewer", "tester"),
        "developer": ("developer", "assigned to", "owner"),
        "comments": ("comments", "remarks", "developer comment", "notes", "action"),
    }
    col_map: dict[str, int] = {}
    for field, names in aliases.items():
        for name in names:
            if name in headers:
                col_map[field] = headers.index(name)
                break
        if field not in col_map:
            for idx, h in enumerate(headers):
                if h and any(name in h for name in names):
                    col_map[field] = idx
                    break
    return col_map


def _parse_docx_items(file_bytes: bytes) -> list[dict]:
    """Extract client defects from Word tables (or structured paragraphs when no defect tables exist)."""
    try:
        doc = Document(BytesIO(file_bytes))
    except Exception as exc:
        raise HTTPException(422, f"Could not read Word document: {exc}") from exc

    table_items: list[dict] = []

    for table in doc.tables:
        if len(table.rows) < 2:
            continue

        # Detect if row 0 is a merged banner row (all cells identical or <= 1 non-empty unique value)
        row0_texts = [c.text.strip() for c in table.rows[0].cells]
        distinct0 = {t for t in row0_texts if t}
        header_row_idx = 1 if (len(distinct0) <= 1 and len(table.rows) >= 3) else 0
        banner_module = next(iter(distinct0)) if header_row_idx == 1 else None

        headers = [c.text.strip().lower() for c in table.rows[header_row_idx].cells]
        col_map = _match_table_columns(headers)

        for row in table.rows[header_row_idx + 1:]:
            cells = row.cells
            cell_texts = [c.text.strip() for c in cells]
            # Skip repeated header rows or merged sub-banner rows
            if [t.lower() for t in cell_texts] == headers:
                continue
            distinct_row = {t for t in cell_texts if t}
            imgs: list[tuple[bytes, str]] = []
            for cell in cells:
                imgs.extend(_extract_element_images(cell._element, doc))
            if not distinct_row and not imgs:
                continue
            if len(distinct_row) == 1 and len(cell_texts) > 2 and not imgs:
                banner_module = next(iter(distinct_row))[:150]
                continue

            get_val = lambda f: cell_texts[col_map[f]] if f in col_map and col_map[f] < len(cell_texts) else ""

            ref_val = get_val("ref")
            mod_val = get_val("module") or banner_module or ""
            summary_src = get_val("summary") or get_val("description") or get_val("comments")
            if not summary_src and distinct_row:
                # Fallback: pick the longest meaningful cell in the row
                used_idxs = {col_map.get(k) for k in ("ref", "priority", "severity", "status", "release") if k in col_map}
                candidates = [t for i, t in enumerate(cell_texts) if i not in used_idxs and t]
                summary_src = max(candidates or list(distinct_row), key=len)

            if not summary_src and not imgs:
                continue

            if ref_val and summary_src and not summary_src.startswith(ref_val):
                summary_text = f"[{ref_val}] {summary_src}"
            else:
                summary_text = summary_src or "Screenshot observation"

            desc = get_val("description") or summary_src
            if ref_val and desc and not desc.startswith(ref_val):
                desc = f"Ref: {ref_val}\n{desc}"

            sev_raw = get_val("severity")
            severity = _norm_choice(sev_raw, ("Critical", "High", "Medium", "Low"), "Medium")
            # Handle "To confirm" / "Confirm" in severity/status
            status_raw = get_val("status")
            if not status_raw and "confirm" in sev_raw.lower():
                status_raw = "Open"

            table_items.append({
                "module_name": mod_val[:150] or None,
                "summary": summary_text[:250],
                "description": desc or None,
                "priority": _norm_choice(get_val("priority"), ("High", "Medium", "Low"), "Medium"),
                "severity": severity,
                "status": _norm_choice(status_raw, ("Open", "In Progress", "Fixed", "Closed", "Deferred"), "Open"),
                "release": get_val("release")[:64] or None,
                "reported_by": get_val("reported_by")[:120] or None,
                "assigned_developer": get_val("developer")[:120] or None,
                "comments": get_val("comments") or None,
                "images": imgs,
            })

    if table_items:
        return table_items

    # 2. Fallback for documents without tables: extract from headings + paragraphs
    items: list[dict] = []
    current_module: str | None = None
    for p in doc.paragraphs:
        text = p.text.strip()
        imgs = _extract_element_images(p._element, doc)
        style_name = (p.style.name if p.style else "").lower()

        if not text and not imgs:
            continue

        if not text and imgs:
            if items:
                items[-1]["images"].extend(imgs)
            else:
                items.append({
                    "module_name": current_module,
                    "summary": "Client observation screenshot",
                    "description": None,
                    "priority": "Medium",
                    "severity": "Medium",
                    "status": "Open",
                    "release": None,
                    "reported_by": None,
                    "assigned_developer": None,
                    "comments": None,
                    "images": imgs,
                })
            continue

        is_heading = "heading" in style_name or (
            len(text) <= 80
            and not text.endswith(".")
            and p.runs
            and all(r.bold for r in p.runs if r.text.strip())
            and not re.match(r"^\s*(\d+[.)]|[-*•])\s+", text)
        )
        if is_heading and not imgs:
            current_module = text[:150]
            continue

        cleaned = re.sub(r"^\s*(?:\d+[.)]|[-*•])\s+", "", text).strip()
        if not cleaned:
            continue
        first_line = cleaned.splitlines()[0].strip()
        items.append({
            "module_name": current_module,
            "summary": first_line[:250],
            "description": cleaned,
            "priority": "Medium",
            "severity": "Medium",
            "status": "Open",
            "release": None,
            "reported_by": None,
            "assigned_developer": None,
            "comments": None,
            "images": imgs,
        })

    return items


def _parse_xlsx_items(file_bytes: bytes) -> list[dict]:
    try:
        wb = load_workbook(BytesIO(file_bytes), read_only=True, data_only=True)
    except Exception as exc:
        raise HTTPException(422, f"Could not read Excel workbook: {exc}") from exc
    try:
        ws = wb.worksheets[0]
        rows = list(ws.iter_rows(values_only=True))
    finally:
        wb.close()
    if len(rows) < 2:
        return []
    header = [str(h).strip().lower() if h is not None else "" for h in rows[0]]

    def find_col(*names: str) -> int | None:
        for n in names:
            if n in header:
                return header.index(n)
        return None

    c_mod = find_col("module", "module name", "section", "requirement")
    c_sum = find_col("summary", "issue", "defect", "bug", "observation", "title", "description")
    c_desc = find_col("description", "details", "notes")
    c_prio = find_col("priority")
    c_sev = find_col("severity")
    c_stat = find_col("status", "state")
    c_rel = find_col("release", "target release")
    c_rep = find_col("reported by", "client", "reviewer")
    c_dev = find_col("developer", "assigned to")
    c_com = find_col("comments", "remarks")

    out: list[dict] = []
    for raw in rows[1:]:
        cell = lambda idx: (str(raw[idx]).strip() if idx is not None and idx < len(raw) and raw[idx] is not None else "")
        summary = cell(c_sum) or cell(c_desc)
        if not summary:
            continue
        out.append({
            "module_name": cell(c_mod)[:150] or None,
            "summary": summary[:250],
            "description": cell(c_desc) or summary,
            "priority": _norm_choice(cell(c_prio), ("High", "Medium", "Low"), "Medium"),
            "severity": _norm_choice(cell(c_sev), ("Critical", "High", "Medium", "Low"), "Medium"),
            "status": _norm_choice(cell(c_stat), ("Open", "In Progress", "Fixed", "Closed", "Deferred"), "Open"),
            "release": cell(c_rel)[:64] or None,
            "reported_by": cell(c_rep)[:120] or None,
            "assigned_developer": cell(c_dev)[:120] or None,
            "comments": cell(c_com) or None,
            "images": [],
        })
    return out


def list_client_defects(
    db: Session,
    user: User,
    project_id: int | None = None,
    search: str | None = None,
    status: str | None = None,
    priority: str | None = None,
) -> list[ClientDefectOut]:
    stmt = select(ClientDefect).order_by(desc(ClientDefect.created_at), desc(ClientDefect.id))
    ids = accessible_project_ids(db, user)
    if ids is not None:
        stmt = stmt.where(ClientDefect.project_id.in_(ids)) if ids else stmt.where(ClientDefect.id == -1)
    if project_id is not None:
        stmt = stmt.where(ClientDefect.project_id == project_id)
    if status:
        stmt = stmt.where(ClientDefect.status == status)
    if priority:
        stmt = stmt.where(ClientDefect.priority == priority)
    if q := (search or "").strip():
        like = f"%{q}%"
        stmt = stmt.where(
            or_(
                ClientDefect.client_code.ilike(like),
                ClientDefect.summary.ilike(like),
                ClientDefect.module_name.ilike(like),
                ClientDefect.description.ilike(like),
                ClientDefect.source_file.ilike(like),
            )
        )
    return [_to_out(item) for item in db.scalars(stmt).unique()]


def create_client_defect(db: Session, user: User, body: ClientDefectIn) -> ClientDefectOut:
    project = _check_project(db, user, body.project_id)
    item = ClientDefect(
        project_id=project.id,
        client_code=_next_client_code(db, project),
        module_name=body.module_name,
        summary=body.summary,
        description=body.description,
        priority=body.priority,
        severity=body.severity,
        status=body.status,
        release=body.release,
        reported_by=body.reported_by,
        assigned_developer=body.assigned_developer,
        comments=body.comments,
        screenshots_json=[],
        created_by_id=user.id,
    )
    db.add(item)
    db.commit()
    db.refresh(item)
    return _to_out(item)


def import_client_defects(
    db: Session,
    user: User,
    project_id: int,
    file_bytes: bytes,
    filename: str,
) -> dict:
    project = _check_project(db, user, project_id)
    lower = (filename or "").lower()
    if lower.endswith(".docx"):
        parsed = _parse_docx_items(file_bytes)
    elif lower.endswith((".xlsx", ".xlsm")):
        parsed = _parse_xlsx_items(file_bytes)
    else:
        raise HTTPException(422, "Upload a Word (.docx) or Excel (.xlsx) document.")

    if not parsed:
        raise HTTPException(422, "No defects or observations found in this document.")

    # Replace any previous import of the exact same source filename in this project so re-imports stay clean
    if filename:
        for old in db.scalars(
            select(ClientDefect).where(
                ClientDefect.project_id == project.id,
                ClientDefect.source_file == filename[:255],
            )
        ).all():
            db.delete(old)
        db.flush()

    created: list[ClientDefect] = []
    for entry in parsed:
        item = ClientDefect(
            project_id=project.id,
            client_code=_next_client_code(db, project),
            source_file=filename[:255],
            module_name=entry["module_name"],
            summary=entry["summary"],
            description=entry["description"],
            priority=entry["priority"],
            severity=entry["severity"],
            status=entry["status"],
            release=entry["release"],
            reported_by=entry["reported_by"],
            assigned_developer=entry["assigned_developer"],
            comments=entry["comments"],
            screenshots_json=[],
            created_by_id=user.id,
        )
        db.add(item)
        db.flush()
        if entry["images"]:
            item.screenshots_json = _save_client_images(item.id, entry["images"])
        created.append(item)

    db.commit()
    return {"created": len(created), "items": [_to_out(i) for i in created]}


def _get_item(db: Session, user: User, item_id: int) -> ClientDefect:
    item = db.get(ClientDefect, item_id)
    ids = accessible_project_ids(db, user)
    if item is None or (ids is not None and item.project_id not in ids):
        raise HTTPException(404, "Client defect not found.")
    return item


def update_client_defect(db: Session, user: User, item_id: int, body: ClientDefectUpdate) -> ClientDefectOut:
    item = _get_item(db, user, item_id)
    for field in body.model_fields_set:
        setattr(item, field, getattr(body, field))
    db.commit()
    db.refresh(item)
    return _to_out(item)


def delete_client_defect(db: Session, user: User, item_id: int) -> None:
    item = _get_item(db, user, item_id)
    db.delete(item)
    db.commit()


def promote_to_defect(db: Session, user: User, item_id: int) -> ClientDefectOut:
    item = _get_item(db, user, item_id)
    if item.promoted_defect_id and item.promoted_defect and not item.promoted_defect.is_deleted:
        return _to_out(item)
    prio = db.scalar(select(Priority).where(Priority.name.ilike(item.priority), Priority.is_active))
    if prio is None:
        prio = db.scalar(select(Priority).where(Priority.name == "Medium")) or db.scalar(select(Priority))
    body = DefectCreate(
        project_id=item.project_id,
        module_name=item.module_name or "Client Feedback",
        summary=item.summary,
        description=item.description or item.summary,
        priority_id=prio.id,
        severity=item.severity or "Medium",
        release=item.release,
        environment="Production",
        developer_name=item.assigned_developer,
        tester_name=item.reported_by or user.full_name,
    )
    defect = defect_service.create_defect(db, user, body, commit=False)
    item.promoted_defect_id = defect.id
    db.commit()
    db.refresh(item)
    return _to_out(item)


def get_screenshot_path(db: Session, user: User, item_id: int, file_name: str) -> Path:
    item = _get_item(db, user, item_id)
    if file_name not in (item.screenshots_json or []):
        raise HTTPException(404, "Screenshot not found.")
    path = Path(get_settings().upload_dir) / "client_defects" / str(item.id) / Path(file_name).name
    if not path.is_file():
        raise HTTPException(404, "Screenshot file is missing.")
    return path
