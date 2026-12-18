from datetime import date, datetime, timedelta, timezone
from io import BytesIO
from typing import Any, Optional

from fastapi import HTTPException
from openpyxl import load_workbook
from sqlalchemy import func, select
from sqlalchemy.orm import Session
from sqlalchemy.orm.attributes import flag_modified

from app.models.defect import Defect
from app.models.lookup import Priority, Status
from app.models.project import Project, ProjectMember
from app.models.test_case import TestCaseRow, TestCaseSheet, TestCaseWorkbook
from app.models.user import Role, User
from app.services import history_service, notification_service
from app.services.defect_service import _resequence_project_defects, next_defect_code


def _find_col_value(data: dict[str, Any], *candidates: str) -> str:
    """Case-insensitive lookup of a column value by candidate header names."""
    normalized = {k.strip().lower(): v for k, v in data.items() if k}
    for cand in candidates:
        val = normalized.get(cand.lower())
        if val is not None and str(val).strip() != "":
            return str(val).strip()
    return ""


def _infer_execution_status(data: dict[str, Any]) -> str:
    """
    Infer Pass / Fail / Hold / Not Run from Status or legacy Actual Result columns.
    """
    for field in ("status", "execution status", "test status", "actual result", "actual_result", "actual", "result"):
        val = _find_col_value(data, field).lower()
        if val in ("pass", "passed"):
            return "Pass"
        if val in ("fail", "failed"):
            return "Fail"
        if val in ("hold", "on hold"):
            return "Hold"
    return "Not Run"


def _create_defect_for_row(
    db: Session,
    *,
    sheet: Optional[TestCaseSheet],
    row: TestCaseRow,
    user: User,
    actual_result: Optional[str] = None,
    comments: Optional[str] = None,
    fallback_project_id: Optional[int] = None,
) -> Optional[str]:
    """Create a linked Defect for a failed Test Case row if one doesn't already exist."""
    if row.linked_defect_id is not None:
        d = db.get(Defect, row.linked_defect_id)
        return d.defect_code if d else None

    target_project_id = (sheet.project_id if sheet else None) or fallback_project_id
    if not target_project_id:
        target_project_id = db.scalar(select(Project.id).order_by(Project.id.asc()))
    if not target_project_id:
        return None

    project = db.get(Project, target_project_id)
    open_status = db.scalar(select(Status).where(Status.name == "Open"))
    if not project or not open_status:
        return None

    data = row.data_json or {}

    # Priority: match Excel 'Priority' column if present, else Medium
    prio_name = _find_col_value(data, "priority")
    priority = None
    if prio_name:
        priority = db.scalar(select(Priority).where(func.lower(Priority.name) == prio_name.lower()))
    if not priority:
        priority = db.scalar(select(Priority).where(Priority.name == "Medium")) or db.scalar(select(Priority))
    if not priority:
        return None

    # Severity: match Excel 'Severity' column if present, else Medium
    sev_val = _find_col_value(data, "severity")
    severity = sev_val.capitalize() if sev_val.lower() in ("critical", "high", "medium", "low") else "Medium"

    # Module: match Excel 'Module' column if present
    module_name = _find_col_value(data, "module", "module name") or None
    testing_phase = _find_col_value(data, "testing phase", "testing_phase", "phase") or None

    # Summary: use Comments column (or modal comments) first, fallback to Test Scenario / first non-empty cell
    comment_text = (comments or "").strip() or _find_col_value(data, "comments", "comment", "remarks")
    scenario_text = _find_col_value(data, "test scenario", "scenario", "title", "summary")
    summary_source = comment_text or scenario_text
    if not summary_source:
        summary_source = next((str(v).strip() for v in data.values() if v is not None and str(v).strip() != ""), f"Row {row.row_index}")
    summary = summary_source[:250]

    # Build a rich description from Test Case details so imported/failed defects aren't blank.
    tc_id = _find_col_value(data, "test case id", "tc id", "id")
    sub_feature = _find_col_value(data, "feature / component", "sub features", "feature", "component")
    expected_text = _find_col_value(data, "expected result", "expected")
    actual_text = _find_col_value(data, "actual result", "actual")
    desc_parts = []
    if tc_id or sub_feature:
        header = f"Test Case: {tc_id}" if tc_id else "Test Case"
        if sub_feature:
            header += f" ({sub_feature})"
        desc_parts.append(header)
    if scenario_text:
        desc_parts.append(f"Scenario: {scenario_text}")
    if expected_text:
        desc_parts.append(f"Expected Result: {expected_text}")
    if actual_text:
        desc_parts.append(f"Actual Result: {actual_text}")
    if comment_text and comment_text != scenario_text:
        desc_parts.append(f"Comments: {comment_text}")
    description = "\n".join(desc_parts) if desc_parts else summary

    release_val = _find_col_value(data, "release", "release month") or None
    defect_code = next_defect_code(db, project.id)

    devs = list(
        db.scalars(
            select(User)
            .join(ProjectMember, ProjectMember.user_id == User.id)
            .join(Role, Role.id == User.role_id)
            .where(ProjectMember.project_id == project.id, Role.code == "DEVELOPER", User.is_active)
        ).unique()
    )

    defect = Defect(
        defect_code=defect_code,
        project_id=project.id,
        module_name=module_name,
        summary=summary,
        description=description,
        status_id=open_status.id,
        priority_id=priority.id,
        severity=severity,
        release=release_val,
        testing_phase=testing_phase,
        created_by_id=user.id,
        assigned_developer_id=None,
        developer_name=None,
        tester_name=user.full_name,
    )
    db.add(defect)
    db.flush()
    row.linked_defect_id = defect.id
    history_service.record(db, defect, user, "CREATED", note=defect.summary)
    msg = f"{user.full_name} logged {defect_code} in {project.code} ({priority.name}): {summary}"
    leads = list(db.scalars(select(User).join(Role).where(Role.code.in_(("TEST_LEAD", "ADMIN")), User.is_active)).unique())
    recipients = [*devs, *[u for u in leads if u not in devs]]
    notification_service.notify(db, recipients, "defect_created", f"New defect {defect_code}", msg, defect, exclude=user)
    return defect_code


def _serialize_cell(value: Any) -> Any:
    """Convert an openpyxl cell value into a JSON-safe representation while preserving content."""
    if value is None:
        return ""
    if isinstance(value, datetime):
        return value.isoformat(sep=" ", timespec="seconds")
    if isinstance(value, date):
        return value.isoformat()
    if isinstance(value, (bool, int, float)):
        return value
    return str(value)


def _extract_sheet_data(ws) -> tuple[list[dict[str, Any]], list[dict[str, Any]]]:
    """
    Dynamically extract columns and rows from any worksheet without assuming
    fixed headers, column names, or template structure.
    """
    all_rows = list(ws.iter_rows(values_only=True))
    # Find the first non-empty row to use as column headers
    header_idx = None
    for idx, row in enumerate(all_rows):
        if any(cell is not None and str(cell).strip() != "" for cell in row):
            header_idx = idx
            break

    if header_idx is None:
        return [], []

    raw_headers = list(all_rows[header_idx])
    # Trim trailing completely empty columns
    while raw_headers and (raw_headers[-1] is None or str(raw_headers[-1]).strip() == ""):
        raw_headers.pop()

    if not raw_headers:
        return [], []

    columns: list[dict[str, Any]] = []
    seen_keys: dict[str, int] = {}
    for order, h in enumerate(raw_headers):
        label = str(h).strip() if h is not None and str(h).strip() != "" else f"Column {order + 1}"
        base_key = label
        count = seen_keys.get(base_key, 0) + 1
        seen_keys[base_key] = count
        key = base_key if count == 1 else f"{base_key}_{count}"
        columns.append({"key": key, "label": label, "order": order})

    data_rows: list[dict[str, Any]] = []
    num_cols = len(columns)
    for raw_row in all_rows[header_idx + 1:]:
        # Skip completely blank rows
        if not any(cell is not None and str(cell).strip() != "" for cell in raw_row[:num_cols]):
            continue
        row_dict: dict[str, Any] = {}
        for i, col in enumerate(columns):
            val = raw_row[i] if i < len(raw_row) else None
            row_dict[col["key"]] = _serialize_cell(val)
        data_rows.append(row_dict)

    return columns, data_rows


def parse_workbook_preview(file_bytes: bytes, filename: str) -> dict[str, Any]:
    """Read all worksheets dynamically and return metadata + first 10 rows per sheet."""
    try:
        wb = load_workbook(filename=BytesIO(file_bytes), data_only=True, read_only=True)
    except Exception as exc:
        raise HTTPException(400, f"Could not read Excel file: {exc}") from exc

    sheets_out: list[dict[str, Any]] = []
    try:
        for sheet_name in wb.sheetnames:
            ws = wb[sheet_name]
            columns, rows = _extract_sheet_data(ws)
            sheets_out.append({
                "sheet_name": sheet_name,
                "columns": columns,
                "total_rows": len(rows),
                "preview_rows": rows[:10],
            })
    finally:
        wb.close()

    return {
        "filename": filename,
        "file_size": len(file_bytes),
        "sheets": sheets_out,
    }


def import_selected_sheets(
    db: Session,
    *,
    file_bytes: bytes,
    filename: str,
    selected_sheets: list[str],
    user: User,
    project_id: Optional[int] = None,
    reimport_mode: str = "new_version",
) -> list[dict[str, Any]]:
    """Import only the user-selected sheets, preserving original names, columns, and rows."""
    if not selected_sheets:
        raise HTTPException(400, "Please select at least one sheet to import.")

    try:
        wb = load_workbook(filename=BytesIO(file_bytes), data_only=True, read_only=True)
    except Exception as exc:
        raise HTTPException(400, f"Could not read Excel file: {exc}") from exc

    workbook_record = TestCaseWorkbook(
        project_id=project_id,
        filename=filename,
        file_size=len(file_bytes),
        uploaded_by=user.id,
        version=1,
    )
    db.add(workbook_record)
    db.flush()

    imported: list[dict[str, Any]] = []
    try:
        available = set(wb.sheetnames)
        for sheet_name in selected_sheets:
            if sheet_name not in available:
                continue
            ws = wb[sheet_name]
            columns, rows = _extract_sheet_data(ws)

            existing_latest = db.scalar(
                select(TestCaseSheet)
                .where(TestCaseSheet.sheet_name == sheet_name, TestCaseSheet.project_id == project_id)
                .order_by(TestCaseSheet.version.desc())
            )

            if reimport_mode == "update_existing" and existing_latest is not None:
                existing_latest.workbook_id = workbook_record.id
                existing_latest.columns_json = columns
                existing_latest.row_count = len(rows)

                existing_rows_by_idx = {
                    r.row_index: r
                    for r in db.scalars(
                        select(TestCaseRow).where(TestCaseRow.sheet_id == existing_latest.id, TestCaseRow.is_deleted.is_(False))
                    ).all()
                }
                for idx, row_data in enumerate(rows, start=1):
                    inferred_status = _infer_execution_status(row_data)
                    if idx in existing_rows_by_idx:
                        r = existing_rows_by_idx[idx]
                        r.data_json = row_data
                        if r.execution_status == "Not Run" and inferred_status != "Not Run":
                            r.execution_status = inferred_status
                        if r.execution_status == "Fail" and r.linked_defect_id is None:
                            _create_defect_for_row(db, sheet=existing_latest, row=r, user=user, fallback_project_id=project_id)
                    else:
                        r = TestCaseRow(
                            sheet_id=existing_latest.id,
                            row_index=idx,
                            data_json=row_data,
                            execution_status=inferred_status,
                        )
                        db.add(r)
                        db.flush()
                        if inferred_status == "Fail":
                            _create_defect_for_row(db, sheet=existing_latest, row=r, user=user, fallback_project_id=project_id)
                db.flush()
                imported.append(_sheet_to_summary(db, existing_latest, filename))
            else:
                next_version = (existing_latest.version + 1) if existing_latest else 1
                sheet_record = TestCaseSheet(
                    workbook_id=workbook_record.id,
                    project_id=project_id,
                    sheet_name=sheet_name,
                    columns_json=columns,
                    row_count=len(rows),
                    version=next_version,
                    is_active=True,
                )
                db.add(sheet_record)
                db.flush()

                for idx, row_data in enumerate(rows, start=1):
                    inferred_status = _infer_execution_status(row_data)
                    r = TestCaseRow(
                        sheet_id=sheet_record.id,
                        row_index=idx,
                        data_json=row_data,
                        execution_status=inferred_status,
                    )
                    db.add(r)
                    db.flush()
                    if inferred_status == "Fail":
                        _create_defect_for_row(db, sheet=sheet_record, row=r, user=user, fallback_project_id=project_id)
                db.flush()
                imported.append(_sheet_to_summary(db, sheet_record, filename))
    finally:
        wb.close()

    db.commit()
    return imported


def _sheet_to_summary(db: Session, sheet: TestCaseSheet, workbook_filename: Optional[str] = None) -> dict[str, Any]:
    counts = dict(
        db.execute(
            select(TestCaseRow.execution_status, func.count(TestCaseRow.id))
            .where(TestCaseRow.sheet_id == sheet.id, TestCaseRow.is_deleted.is_(False))
            .group_by(TestCaseRow.execution_status)
        ).all()
    )
    if workbook_filename is None:
        wb = db.get(TestCaseWorkbook, sheet.workbook_id)
        workbook_filename = wb.filename if wb else ""

    return {
        "id": sheet.id,
        "workbook_id": sheet.workbook_id,
        "workbook_filename": workbook_filename,
        "project_id": sheet.project_id,
        "sheet_name": sheet.sheet_name,
        "columns": sheet.columns_json or [],
        "row_count": sheet.row_count,
        "version": sheet.version,
        "is_active": sheet.is_active,
        "field_mapping": sheet.field_mapping_json,
        "pass_count": counts.get("Pass", 0),
        "fail_count": counts.get("Fail", 0),
        "not_run_count": counts.get("Not Run", 0),
        "created_at": sheet.created_at,
    }


def list_sheets(db: Session, project_id: Optional[int] = None) -> list[dict[str, Any]]:
    stmt = select(TestCaseSheet).where(TestCaseSheet.is_active.is_(True))
    if project_id is not None:
        stmt = stmt.where(TestCaseSheet.project_id == project_id)
    sheets = db.scalars(stmt.order_by(TestCaseSheet.created_at.asc(), TestCaseSheet.id.asc())).all()
    return [_sheet_to_summary(db, s) for s in sheets]


def delete_project_test_cases(db: Session, project_id: int) -> None:
    sheets = db.scalars(select(TestCaseSheet).where(TestCaseSheet.project_id == project_id)).all()
    for s in sheets:
        db.delete(s)
    workbooks = db.scalars(select(TestCaseWorkbook).where(TestCaseWorkbook.project_id == project_id)).all()
    for wb in workbooks:
        db.delete(wb)
    db.commit()


def get_test_case_metrics(db: Session, project_id: Optional[int] = None) -> dict[str, Any]:
    stmt = (
        select(TestCaseRow)
        .join(TestCaseSheet, TestCaseSheet.id == TestCaseRow.sheet_id)
        .where(TestCaseSheet.is_active.is_(True), TestCaseRow.is_deleted.is_(False))
    )
    if project_id is not None:
        stmt = stmt.where(TestCaseSheet.project_id == project_id)
    rows = db.scalars(stmt).all()

    total_tc = len(rows)
    passed = 0
    failed = 0
    executed = 0
    first_time_passed = 0

    for r in rows:
        data = r.data_json or {}
        status_val = _find_col_value(data, "status", "execution status").lower()
        actual_val = _find_col_value(data, "actual result", "actual_result", "result").lower()

        is_pass = status_val in ("pass", "passed") or actual_val in ("pass", "passed") or r.execution_status == "Pass"
        is_fail = status_val in ("fail", "failed") or actual_val in ("fail", "failed") or r.execution_status == "Fail"
        if status_val in ("pass", "passed", "fail", "failed", "executed") or r.execution_status in ("Pass", "Fail"):
            executed += 1
            if is_pass:
                passed += 1
            elif is_fail:
                failed += 1
            if r.first_execution_status == "Pass" or (r.first_execution_status is None and is_pass and not r.linked_defect_id):
                first_time_passed += 1

    defect_stmt = select(func.count(Defect.id)).where(Defect.deleted_at.is_(None))
    if project_id is not None:
        defect_stmt = defect_stmt.where(Defect.project_id == project_id)
    total_defects = db.scalar(defect_stmt) or 0

    edr = round((total_defects / total_tc) * 100, 2) if total_tc > 0 else 0.0
    ftpr = round((first_time_passed / executed) * 100, 2) if executed > 0 else 0.0

    return {
        "total_test_cases": total_tc,
        "executed_test_cases": executed,
        "passed_test_cases": passed,
        "failed_test_cases": failed,
        "first_time_passed": first_time_passed,
        "total_defects": total_defects,
        "edr": edr,
        "ftpr": ftpr,
    }


def get_sheet_detail(db: Session, sheet_id: int) -> dict[str, Any]:
    sheet = db.get(TestCaseSheet, sheet_id)
    if not sheet:
        raise HTTPException(404, "Test case sheet not found.")

    rows = db.scalars(
        select(TestCaseRow)
        .where(TestCaseRow.sheet_id == sheet_id, TestCaseRow.is_deleted.is_(False))
        .order_by(TestCaseRow.row_index.asc())
    ).all()

    defect_ids = [r.linked_defect_id for r in rows if r.linked_defect_id]
    defect_codes: dict[int, str] = {}
    if defect_ids:
        for d_id, d_code in db.execute(
            select(Defect.id, Defect.defect_code).where(Defect.id.in_(defect_ids), Defect.is_deleted.is_(False))
        ).all():
            defect_codes[d_id] = d_code

    rows_out = [
        {
            "id": r.id,
            "sheet_id": r.sheet_id,
            "row_index": r.row_index,
            "data": r.data_json or {},
            "execution_status": r.execution_status,
            "actual_result": r.actual_result,
            "comments": r.comments,
            "executed_by": r.executed_by,
            "executed_at": r.executed_at,
            "exec_count": r.exec_count or 0,
            "pass_count": r.pass_count or 0,
            "fail_count": r.fail_count or 0,
            "first_execution_status": r.first_execution_status,
            "linked_defect_id": r.linked_defect_id if r.linked_defect_id in defect_codes else None,
            "linked_defect_code": defect_codes.get(r.linked_defect_id) if r.linked_defect_id else None,
        }
        for r in rows
    ]

    return {
        "sheet": _sheet_to_summary(db, sheet),
        "rows": rows_out,
        "total_rows": len(rows_out),
    }


def update_field_mapping(db: Session, sheet_id: int, mapping: dict[str, Any]) -> dict[str, Any]:
    sheet = db.get(TestCaseSheet, sheet_id)
    if not sheet:
        raise HTTPException(404, "Test case sheet not found.")
    sheet.field_mapping_json = mapping
    db.commit()
    db.refresh(sheet)
    return _sheet_to_summary(db, sheet)


def execute_test_case_row(
    db: Session,
    *,
    row_id: int,
    execution_status: str,
    actual_result: Optional[str],
    comments: Optional[str],
    user: User,
    fallback_project_id: Optional[int] = None,
) -> dict[str, Any]:
    row = db.get(TestCaseRow, row_id)
    if not row or row.is_deleted:
        raise HTTPException(404, "Test case row not found.")

    sheet = db.get(TestCaseSheet, row.sheet_id)
    row.execution_status = execution_status
    row.actual_result = actual_result
    row.comments = comments
    row.executed_by = user.id
    row.executed_at = datetime.now(timezone.utc)

    if execution_status in ("Pass", "Fail"):
        row.exec_count = (row.exec_count or 0) + 1
        if execution_status == "Pass":
            row.pass_count = (row.pass_count or 0) + 1
        else:
            row.fail_count = (row.fail_count or 0) + 1
        if not row.first_execution_status:
            row.first_execution_status = execution_status

    # Reflect Status (Pass/Fail/Not Run/Hold) in Status column and tester's text in Actual Result column
    data = dict(row.data_json or {})
    status_key = next((k for k in data if k.strip().lower() in ("status", "execution status")), None)
    actual_key = next((k for k in data if k.strip().lower() in ("actual result", "actual_result", "result")), None)
    comments_key = next((k for k in data if k.strip().lower() in ("comments", "comment", "remarks")), None)

    if status_key:
        data[status_key] = execution_status
    if actual_key:
        data[actual_key] = actual_result or ""

    if comments and comments_key:
        data[comments_key] = comments

    row.data_json = data
    flag_modified(row, "data_json")

    # Only create a linked defect when a tester marks a Test Case as Fail
    # AND no defect is already linked (prevents duplicate defect creation).
    linked_defect_code: Optional[str] = None
    if execution_status == "Fail":
        linked_defect_code = _create_defect_for_row(
            db,
            sheet=sheet,
            row=row,
            user=user,
            actual_result=actual_result,
            comments=comments,
            fallback_project_id=fallback_project_id,
        )
    elif row.linked_defect_id:
        d = db.get(Defect, row.linked_defect_id)
        row.linked_defect_id = None
        if d:
            pid = d.project_id
            db.delete(d)
            db.flush()
            _resequence_project_defects(db, pid)

    db.commit()
    db.refresh(row)

    return {
        "id": row.id,
        "sheet_id": row.sheet_id,
        "row_index": row.row_index,
        "data": row.data_json or {},
        "execution_status": row.execution_status,
        "actual_result": row.actual_result,
        "comments": row.comments,
        "executed_by": row.executed_by,
        "executed_at": row.executed_at,
        "exec_count": row.exec_count or 0,
        "pass_count": row.pass_count or 0,
        "fail_count": row.fail_count or 0,
        "first_execution_status": row.first_execution_status,
        "linked_defect_id": row.linked_defect_id,
        "linked_defect_code": linked_defect_code,
    }


def _next_test_case_id(sheet: TestCaseSheet, rows: list[TestCaseRow]) -> tuple[str | None, str]:
    import re
    cols = sheet.columns_json or []
    tc_col = next(
        (c for c in cols if re.search(r"test\s*case\s*id|^tc\s*id$", f"{c.get('label','')} {c.get('key','')}", re.I)),
        None,
    )
    if not tc_col:
        return None, ""
    key = tc_col["key"]
    best_prefix, max_num, pad = None, 0, 2
    for r in rows:
        val = str((r.data_json or {}).get(key, "")).strip()
        m = re.match(r"^(.*?)(\d+)$", val)
        if m:
            num = int(m.group(2))
            if num >= max_num:
                max_num = num
                best_prefix = m.group(1)
                pad = max(pad, len(m.group(2)))
    if best_prefix is None:
        short = re.split(r"\s*[-–]\s*", (sheet.sheet_name or "").strip())[0].strip()
        prefix = f"{short}-" if short and len(short) <= 6 else "TC-"
        return key, f"{prefix}{str(1).zfill(pad)}"
    return key, f"{best_prefix}{str(max_num + 1).zfill(pad)}"


def get_row_detail(db: Session, row_id: int) -> dict[str, Any]:
    row = db.get(TestCaseRow, row_id)
    if not row or row.is_deleted:
        raise HTTPException(404, "Test case row not found.")
    sheet = db.get(TestCaseSheet, row.sheet_id)
    if not sheet:
        raise HTTPException(404, "Test case sheet not found.")
    linked_defect_code = None
    if row.linked_defect_id:
        d = db.get(Defect, row.linked_defect_id)
        if d:
            linked_defect_code = d.defect_code
    return {
        "sheet_id": sheet.id,
        "sheet_name": sheet.sheet_name,
        "project_id": sheet.project_id,
        "columns": sheet.columns_json or [],
        "row": {
            "id": row.id,
            "sheet_id": row.sheet_id,
            "row_index": row.row_index,
            "data": row.data_json or {},
            "execution_status": row.execution_status,
            "actual_result": row.actual_result,
            "comments": row.comments,
            "linked_defect_id": row.linked_defect_id,
            "linked_defect_code": linked_defect_code,
            "executed_at": row.executed_at.isoformat() if row.executed_at else None,
        },
    }


def add_sheet_row(db: Session, sheet_id: int, data: dict[str, Any]) -> dict[str, Any]:
    sheet = db.get(TestCaseSheet, sheet_id)
    if not sheet:
        raise HTTPException(404, "Test case sheet not found.")
    existing_rows = db.scalars(
        select(TestCaseRow).where(TestCaseRow.sheet_id == sheet_id, TestCaseRow.is_deleted.is_(False))
    ).all()
    max_idx = max((r.row_index for r in existing_rows), default=0)
    payload = dict(data)
    tc_key, next_tc_id = _next_test_case_id(sheet, existing_rows)
    if tc_key and not str(payload.get(tc_key, "")).strip():
        payload[tc_key] = next_tc_id
    row = TestCaseRow(sheet_id=sheet_id, row_index=max_idx + 1, data_json=payload)
    db.add(row)
    sheet.row_count = (sheet.row_count or 0) + 1
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "sheet_id": row.sheet_id,
        "row_index": row.row_index,
        "data": row.data_json or {},
        "execution_status": row.execution_status,
        "actual_result": row.actual_result,
        "comments": row.comments,
        "executed_by": row.executed_by,
        "executed_at": row.executed_at,
        "exec_count": row.exec_count or 0,
        "pass_count": row.pass_count or 0,
        "fail_count": row.fail_count or 0,
        "first_execution_status": row.first_execution_status,
        "linked_defect_id": row.linked_defect_id,
        "linked_defect_code": None,
    }


def update_sheet_row(db: Session, row_id: int, data: dict[str, Any], user: User | None = None) -> dict[str, Any]:
    row = db.get(TestCaseRow, row_id)
    if not row or row.is_deleted:
        raise HTTPException(404, "Test case row not found.")
    row.data_json = data
    linked_defect_code = None
    if row.linked_defect_id:
        d = db.get(Defect, row.linked_defect_id)
        if d and not d.is_deleted:
            linked_defect_code = d.defect_code
            mod = _find_col_value(data, "module", "module name")
            if mod:
                d.module_name = mod
            summary_src = (
                (row.comments or "").strip()
                or _find_col_value(data, "comments", "comment", "remarks")
                or _find_col_value(data, "test scenario", "scenario", "title", "summary")
            )
            if summary_src:
                d.summary = summary_src[:250]
            prio_val = _find_col_value(data, "priority")
            if prio_val:
                prio = db.scalar(select(Priority).where(func.lower(Priority.name) == prio_val.lower()))
                if prio:
                    d.priority_id = prio.id
            sev_val = _find_col_value(data, "severity")
            if sev_val:
                d.severity = sev_val.capitalize()
            phase_val = _find_col_value(data, "testing phase", "testing_phase", "phase")
            d.testing_phase = phase_val or None
            release_val = _find_col_value(data, "release", "release month")
            d.release = release_val or None
            d.updated_at = datetime.now(timezone.utc)
            if d.assigned_developer:
                actor_name = user.full_name if user else "Tester"
                notification_service.notify(
                    db, [d.assigned_developer], "defect_assigned",
                    f"{d.defect_code} updated",
                    f"{actor_name} updated {d.defect_code}: {d.summary}",
                    d, exclude=user,
                )
    db.commit()
    db.refresh(row)
    return {
        "id": row.id,
        "sheet_id": row.sheet_id,
        "row_index": row.row_index,
        "data": row.data_json or {},
        "execution_status": row.execution_status,
        "actual_result": row.actual_result,
        "comments": row.comments,
        "executed_by": row.executed_by,
        "executed_at": row.executed_at,
        "exec_count": row.exec_count or 0,
        "pass_count": row.pass_count or 0,
        "fail_count": row.fail_count or 0,
        "first_execution_status": row.first_execution_status,
        "linked_defect_id": row.linked_defect_id,
        "linked_defect_code": linked_defect_code,
    }


def _renumber_active_rows(db: Session, sheet_id: int) -> None:
    sheet = db.get(TestCaseSheet, sheet_id)
    remaining = db.scalars(
        select(TestCaseRow)
        .where(TestCaseRow.sheet_id == sheet_id, TestCaseRow.is_deleted.is_(False))
        .order_by(TestCaseRow.row_index.asc(), TestCaseRow.id.asc())
    ).all()
    for idx, r in enumerate(remaining, start=1):
        r.row_index = idx
    if sheet:
        sheet.row_count = len(remaining)


def delete_sheet_row(db: Session, row_id: int, user: User | None = None) -> None:
    row = db.get(TestCaseRow, row_id)
    if not row or row.is_deleted:
        raise HTTPException(404, "Test case row not found.")
    row.is_deleted = True
    row.deleted_at = datetime.now(timezone.utc)
    row.deleted_by_id = user.id if user else None
    db.flush()
    _renumber_active_rows(db, row.sheet_id)
    db.commit()


def list_deleted_rows(db: Session) -> list[dict[str, Any]]:
    cutoff = datetime.now(timezone.utc) - timedelta(days=30)
    rows = list(
        db.scalars(
            select(TestCaseRow)
            .where(TestCaseRow.is_deleted.is_(True), (TestCaseRow.deleted_at >= cutoff) | (TestCaseRow.deleted_at.is_(None)))
            .order_by(TestCaseRow.deleted_at.desc().nulls_last(), TestCaseRow.id.desc())
        ).all()
    )
    if not rows:
        return []
    sheet_ids = list({r.sheet_id for r in rows})
    sheets = {s.id: s for s in db.scalars(select(TestCaseSheet).where(TestCaseSheet.id.in_(sheet_ids))).all()}
    proj_ids = list({s.project_id for s in sheets.values() if s.project_id})
    projects = {p.id: p for p in db.scalars(select(Project).where(Project.id.in_(proj_ids))).all()} if proj_ids else {}
    user_ids = list({r.deleted_by_id for r in rows if r.deleted_by_id})
    users = {u.id: u for u in db.scalars(select(User).where(User.id.in_(user_ids))).all()} if user_ids else {}

    out = []
    for r in rows:
        sheet = sheets.get(r.sheet_id)
        proj = projects.get(sheet.project_id) if sheet and sheet.project_id else None
        deleter = users.get(r.deleted_by_id) if r.deleted_by_id else None
        data = r.data_json or {}
        tc_id = _find_col_value(data, "test case id", "tc id", "id") or f"Row #{r.row_index}"
        summary = (
            _find_col_value(data, "test scenario", "scenario", "title", "summary")
            or _find_col_value(data, "feature / components", "sub features", "module", "requirement")
            or ""
        )
        out.append({
            "id": r.id,
            "sheet_id": r.sheet_id,
            "sheet_name": sheet.sheet_name if sheet else "Sheet",
            "project_id": sheet.project_id if sheet else None,
            "project_name": proj.name if proj else "—",
            "project_code": proj.code if proj else "",
            "test_case_id": tc_id,
            "summary": summary,
            "execution_status": r.execution_status,
            "deleted_at": r.deleted_at.isoformat() if r.deleted_at else None,
            "deleted_by": {"id": deleter.id, "full_name": deleter.full_name} if deleter else None,
        })
    return out


def restore_sheet_row(db: Session, row_id: int) -> dict[str, Any]:
    row = db.get(TestCaseRow, row_id)
    if not row or not row.is_deleted:
        raise HTTPException(404, "Deleted test case not found.")
    row.is_deleted = False
    row.deleted_at = None
    row.deleted_by_id = None
    db.flush()
    _renumber_active_rows(db, row.sheet_id)
    db.commit()
    db.refresh(row)
    return get_row_detail(db, row.id)


def get_rtm(db: Session, project_id: Optional[int] = None, release: Optional[str] = None) -> dict[str, Any]:
    """Build Requirement Traceability Matrix (RTM) from active Test Case sheets and linked Defects."""
    sheet_stmt = select(TestCaseSheet).where(TestCaseSheet.is_active.is_(True)).order_by(TestCaseSheet.id.asc())
    if project_id is not None:
        sheet_stmt = sheet_stmt.where(TestCaseSheet.project_id == project_id)
    sheets = list(db.scalars(sheet_stmt).all())
    if not sheets:
        return {
            "summary": {
                "total_requirements": 0, "ready_requirements": 0, "impacted_requirements": 0,
                "total_cases": 0, "executed_cases": 0, "passed": 0, "failed": 0, "not_run": 0,
                "open_defects": 0, "deferred_defects": 0, "coverage_pct": 0, "pass_pct": 0,
            },
            "releases": [],
            "requirements": [],
            "rows": [],
        }

    sheet_map = {s.id: s for s in sheets}
    tc_rows = list(
        db.scalars(
            select(TestCaseRow)
            .where(TestCaseRow.sheet_id.in_(list(sheet_map.keys())), TestCaseRow.is_deleted.is_(False))
            .order_by(TestCaseRow.sheet_id.asc(), TestCaseRow.row_index.asc())
        ).all()
    )

    defect_ids = [r.linked_defect_id for r in tc_rows if r.linked_defect_id]
    defect_map: dict[int, Defect] = {}
    if defect_ids:
        for d in db.scalars(select(Defect).where(Defect.id.in_(defect_ids), Defect.is_deleted.is_(False))).unique():
            defect_map[d.id] = d

    auto_req_ids: dict[str, str] = {}
    all_releases: set[str] = set()
    raw_entries: list[dict[str, Any]] = []

    for r in tc_rows:
        sheet = sheet_map[r.sheet_id]
        data = r.data_json or {}
        requirement = (_find_col_value(data, "module", "module name", "requirement") or sheet.sheet_name).strip()
        explicit_req_id = _find_col_value(data, "req id", "reqid", "requirement id", "req_id")
        if explicit_req_id:
            req_id = explicit_req_id
        else:
            if requirement not in auto_req_ids:
                auto_req_ids[requirement] = f"REQ-{len(auto_req_ids) + 1:02d}"
            req_id = auto_req_ids[requirement]

        sub_feature = _find_col_value(data, "feature / component", "sub features", "feature", "component", "subsite name")
        tc_id = _find_col_value(data, "test case id", "tc id", "test case", "id") or f"Row {r.row_index}"
        scenario = _find_col_value(data, "test scenario", "scenario", "title", "functionality", "summary", "step-by-step test procedure", "test steps")
        exec_status = r.execution_status or "Not Run"

        d = defect_map.get(r.linked_defect_id) if r.linked_defect_id else None
        row_release = (d.release if d and d.release else None) or _find_col_value(data, "release", "target release", "rel") or ""
        if row_release:
            all_releases.add(row_release)

        defect_info = None
        if d:
            defect_info = {
                "id": d.id,
                "defect_code": d.defect_code,
                "status_name": d.status.name,
                "status_code": d.status.code,
                "status_color": d.status.color,
                "is_closed": d.status.is_closed,
                "priority_name": d.priority.name if d.priority else None,
                "severity": d.severity,
                "developer_name": d.developer_name,
                "release": d.release,
            }

        if defect_info and defect_info["status_code"] == "DEFERRED":
            readiness = "Deferred"
        elif exec_status == "Fail" or (defect_info and not defect_info["is_closed"]):
            readiness = "Impacted"
        elif exec_status == "Pass" and (not defect_info or defect_info["is_closed"]):
            readiness = "Verified"
        else:
            readiness = "Pending"

        raw_entries.append({
            "id": r.id,
            "sheet_id": sheet.id,
            "sheet_name": sheet.sheet_name,
            "row_index": r.row_index,
            "req_id": req_id,
            "requirement": requirement,
            "sub_feature": sub_feature,
            "test_case_id": tc_id,
            "scenario": scenario,
            "execution_status": exec_status,
            "linked_defect": defect_info,
            "release": row_release,
            "readiness": readiness,
        })

    release_filter = (release or "").strip().lower()
    matrix_rows = [
        entry for entry in raw_entries
        if not release_filter or entry["release"].strip().lower() == release_filter
    ]

    req_agg: dict[str, dict[str, Any]] = {}
    passed_total = failed_total = not_run_total = 0
    open_defect_ids: set[int] = set()
    deferred_defect_ids: set[int] = set()

    for entry in matrix_rows:
        exec_status = entry["execution_status"]
        defect_info = entry["linked_defect"]
        if exec_status == "Pass":
            passed_total += 1
        elif exec_status == "Fail":
            failed_total += 1
        else:
            not_run_total += 1

        if defect_info:
            if defect_info["status_code"] == "DEFERRED":
                deferred_defect_ids.add(defect_info["id"])
            elif not defect_info["is_closed"]:
                open_defect_ids.add(defect_info["id"])

        req_key = entry["requirement"]
        agg = req_agg.setdefault(req_key, {
            "req_id": entry["req_id"],
            "requirement": req_key,
            "total_cases": 0,
            "passed": 0,
            "failed": 0,
            "not_run": 0,
            "_open_defects": set(),
            "_deferred_defects": set(),
            "_closed_defects": set(),
            "_releases": set(),
        })
        agg["total_cases"] += 1
        if entry["release"]:
            agg["_releases"].add(entry["release"])
        if exec_status == "Pass":
            agg["passed"] += 1
        elif exec_status == "Fail":
            agg["failed"] += 1
        else:
            agg["not_run"] += 1
        if defect_info:
            if defect_info["status_code"] == "DEFERRED":
                agg["_deferred_defects"].add(defect_info["id"])
            elif defect_info["is_closed"]:
                agg["_closed_defects"].add(defect_info["id"])
            else:
                agg["_open_defects"].add(defect_info["id"])

    requirements: list[dict[str, Any]] = []
    ready_reqs = impacted_reqs = 0
    for agg in req_agg.values():
        total_c = agg["total_cases"]
        executed_c = agg["passed"] + agg["failed"]
        open_d = len(agg["_open_defects"])
        deferred_d = len(agg["_deferred_defects"])
        closed_d = len(agg["_closed_defects"])
        if open_d > 0 or (agg["failed"] > 0 and deferred_d == 0):
            req_status = "Impacted"
            impacted_reqs += 1
        elif deferred_d > 0 and open_d == 0:
            req_status = "Deferred"
        elif total_c > 0 and agg["passed"] == total_c:
            req_status = "Ready"
            ready_reqs += 1
        else:
            req_status = "In Progress"
        requirements.append({
            "req_id": agg["req_id"],
            "requirement": agg["requirement"],
            "releases": sorted(agg["_releases"]),
            "total_cases": total_c,
            "passed": agg["passed"],
            "failed": agg["failed"],
            "not_run": agg["not_run"],
            "open_defects": open_d,
            "deferred_defects": deferred_d,
            "closed_defects": closed_d,
            "coverage_pct": round((executed_c / total_c) * 100) if total_c else 0,
            "pass_pct": round((agg["passed"] / total_c) * 100) if total_c else 0,
            "status": req_status,
        })

    month_order = {m: i for i, m in enumerate(["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"])}
    rel_map: dict[str, dict[str, Any]] = {}
    for mr in matrix_rows:
        r_name = (mr.get("release") or "").strip() or "Unassigned"
        if r_name not in rel_map:
            rel_map[r_name] = {
                "release": r_name,
                "total_cases": 0,
                "passed": 0,
                "failed": 0,
                "not_run": 0,
                "_open_ids": set(),
                "_closed_ids": set(),
                "_deferred_ids": set(),
            }
        bucket = rel_map[r_name]
        bucket["total_cases"] += 1
        st = mr["execution_status"]
        if st == "Pass":
            bucket["passed"] += 1
        elif st == "Fail":
            bucket["failed"] += 1
        else:
            bucket["not_run"] += 1
        ld = mr.get("linked_defect")
        if ld:
            if ld.get("is_closed"):
                bucket["_closed_ids"].add(ld["id"])
            elif (ld.get("status_code") or "").upper() == "DEFERRED" or "defer" in (ld.get("status_name") or "").lower():
                bucket["_deferred_ids"].add(ld["id"])
            else:
                bucket["_open_ids"].add(ld["id"])

    release_progress = []
    for r_name, b in sorted(
        rel_map.items(),
        key=lambda kv: (1 if kv[0] == "Unassigned" else 0, month_order.get(kv[0], 99), kv[0]),
    ):
        tot = b["total_cases"]
        exe = b["passed"] + b["failed"]
        release_progress.append({
            "release": r_name,
            "total_cases": tot,
            "executed_cases": exe,
            "passed": b["passed"],
            "failed": b["failed"],
            "not_run": b["not_run"],
            "open_defects": len(b["_open_ids"]),
            "closed_defects": len(b["_closed_ids"]),
            "deferred_defects": len(b["_deferred_ids"]),
            "coverage_pct": round((exe / tot) * 100) if tot else 0,
            "pass_pct": round((b["passed"] / tot) * 100) if tot else 0,
        })

    total_cases = len(matrix_rows)
    executed_cases = passed_total + failed_total
    return {
        "summary": {
            "total_requirements": len(requirements),
            "ready_requirements": ready_reqs,
            "impacted_requirements": impacted_reqs,
            "total_cases": total_cases,
            "executed_cases": executed_cases,
            "passed": passed_total,
            "failed": failed_total,
            "not_run": not_run_total,
            "open_defects": len(open_defect_ids),
            "deferred_defects": len(deferred_defect_ids),
            "coverage_pct": round((executed_cases / total_cases) * 100) if total_cases else 0,
            "pass_pct": round((passed_total / total_cases) * 100) if total_cases else 0,
        },
        "releases": sorted(all_releases),
        "release_progress": release_progress,
        "requirements": requirements,
        "rows": matrix_rows,
    }


def export_rtm_excel(db: Session, project_id: Optional[int] = None, release: Optional[str] = None) -> bytes:
    """Export Requirement Traceability Matrix (Summary + Traceability Matrix) to Excel."""
    from app.services import excel_service

    rtm = get_rtm(db, project_id=project_id, release=release)
    wb = Workbook()
    excel_service._sheet(
        wb,
        "Requirement Summary",
        ["Req ID", "Requirement", "Release", "Total Test Cases", "Passed", "Failed", "Not Run", "Open Defects", "Deferred Defects", "Closed Defects", "Coverage %", "Pass %", "Readiness"],
        [
            [
                r["req_id"], r["requirement"], ", ".join(r.get("releases") or []), r["total_cases"], r["passed"], r["failed"], r["not_run"],
                r["open_defects"], r.get("deferred_defects", 0), r["closed_defects"], f"{r['coverage_pct']}%", f"{r['pass_pct']}%", r["status"],
            ]
            for r in rtm["requirements"]
        ],
        first=True,
    )
    excel_service._sheet(
        wb,
        "Traceability Matrix",
        ["Sheet", "Req ID", "Requirement", "Sub Features", "Test Case ID", "Test Scenario", "Execution Status", "Linked Defect", "Defect Status", "Release", "Priority", "Developer", "Readiness"],
        [
            [
                row["sheet_name"],
                row["req_id"],
                row["requirement"],
                row["sub_feature"] or "",
                row["test_case_id"],
                row["scenario"] or "",
                row["execution_status"],
                row["linked_defect"]["defect_code"] if row["linked_defect"] else "",
                row["linked_defect"]["status_name"] if row["linked_defect"] else "",
                row.get("release") or "",
                row["linked_defect"]["priority_name"] if row["linked_defect"] else "",
                row["linked_defect"]["developer_name"] or "" if row["linked_defect"] else "",
                row["readiness"],
            ]
            for row in rtm["rows"]
        ],
    )
    return excel_service._bytes(wb)


def assign_rtm_release(
    db: Session,
    *,
    release: str,
    project_id: Optional[int] = None,
    requirement: Optional[str] = None,
    row_id: Optional[int] = None,
    apply_all: bool = False,
) -> int:
    """Assign a Release (e.g. Jan, Feb) to all rows, a Requirement's rows, or a specific TestCaseRow (plus linked Defects)."""
    clean_release = (release or "").strip()
    if apply_all:
        sheet_stmt = select(TestCaseSheet).where(TestCaseSheet.is_active.is_(True))
        if project_id is not None:
            sheet_stmt = sheet_stmt.where(TestCaseSheet.project_id == project_id)
        sheet_ids = list(db.scalars(sheet_stmt.with_only_columns(TestCaseSheet.id)).all())
        if not sheet_ids:
            return 0
        targets = list(
            db.scalars(
                select(TestCaseRow).where(TestCaseRow.sheet_id.in_(sheet_ids), TestCaseRow.is_deleted.is_(False))
            ).all()
        )
    elif row_id is not None:
        row = db.get(TestCaseRow, row_id)
        if not row:
            raise HTTPException(404, "Test case row not found.")
        targets = [row]
    elif requirement is not None:
        sheet_stmt = select(TestCaseSheet).where(TestCaseSheet.is_active.is_(True))
        if project_id is not None:
            sheet_stmt = sheet_stmt.where(TestCaseSheet.project_id == project_id)
        sheets = {s.id: s for s in db.scalars(sheet_stmt).all()}
        if not sheets:
            return 0
        rows = list(
            db.scalars(
                select(TestCaseRow).where(TestCaseRow.sheet_id.in_(list(sheets.keys())), TestCaseRow.is_deleted.is_(False))
            ).all()
        )
        want = requirement.strip().lower()
        targets = [
            r for r in rows
            if (_find_col_value(r.data_json or {}, "module", "module name", "requirement") or sheets[r.sheet_id].sheet_name).strip().lower() == want
        ]
    else:
        raise HTTPException(400, "Provide either row_id or requirement.")

    defect_ids = [r.linked_defect_id for r in targets if r.linked_defect_id]
    defect_map: dict[int, Defect] = {}
    if defect_ids:
        for d in db.scalars(select(Defect).where(Defect.id.in_(defect_ids), Defect.is_deleted.is_(False))).unique():
            defect_map[d.id] = d

    for r in targets:
        data = dict(r.data_json or {})
        if clean_release:
            data["Release"] = clean_release
        else:
            data.pop("Release", None)
        r.data_json = data
        flag_modified(r, "data_json")
        if r.linked_defect_id and r.linked_defect_id in defect_map:
            defect_map[r.linked_defect_id].release = clean_release or None

    db.commit()
    return len(targets)
