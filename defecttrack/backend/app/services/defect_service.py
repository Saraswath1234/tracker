"""Defect business logic: creation with safe IDs, edits, workflow, retest, comments, attachments."""

import uuid
from datetime import datetime, timedelta, timezone
from pathlib import Path

from fastapi import HTTPException, UploadFile
from sqlalchemy import Select, asc, desc, func, or_, select, update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import (
    Defect, DefectAttachment, DefectComment, DefectHistory, Priority, Project, ProjectMember, ProjectModule,
    RetestRecord, Status, User, WorkflowTransition,
)
from app.models import Role
from app.schemas.defect import (
    REQUIRED_ON_CREATE, DefectCreate, DefectDetail, DefectListItem, DefectPermissions, DefectUpdate,
    PendingRetestItem, TransitionOption,
)
from app.services import history_service, notification_service
from app.services.project_access import accessible_project_ids, can_view_defect, scope_defects
from app.services.settings_service import get_setting
from app.utilities import permissions as P

CONTENT_FIELDS = {
    "module_name": "Module", "summary": "Summary", "description": "Description", "environment": "Environment",
    "application_url": "Application URL", "severity": "Severity", "release": "Release", "testing_phase": "Testing Phase", "rca": "RCA",
}


def now() -> datetime:
    return datetime.now(timezone.utc)


# ---------------------------------------------------------------- lookups and guards

def get_defect(db: Session, user: User, defect_id: int) -> Defect:
    d = db.get(Defect, defect_id)
    if d is None or d.project.is_deleted or not can_view_defect(db, user, d):
        raise HTTPException(404, "Defect not found, or you don't have access to it.")
    return d


def get_by_code(db: Session, user: User, code: str) -> Defect:
    d = db.scalar(select(Defect).where(func.upper(Defect.defect_code) == code.upper()))
    if d is None or not can_view_defect(db, user, d):
        raise HTTPException(404, "Defect not found, or you don't have access to it.")
    return d


def status_by_code(db: Session, code: str) -> Status:
    s = db.scalar(select(Status).where(Status.code == code))
    if s is None:
        raise HTTPException(500, f"Status {code} is missing. Run the database initialiser.")
    return s


def _is_member(db: Session, user: User, project_id: int, role: str | None = None) -> bool:
    stmt = select(ProjectMember.id).where(ProjectMember.project_id == project_id, ProjectMember.user_id == user.id)
    if role:
        stmt = stmt.where(ProjectMember.member_role == role)
    return db.scalar(stmt) is not None


def _role(user: User) -> str:
    return user.role.code


def _can_edit(db: Session, user: User, d: Defect) -> bool:
    if user.has_permission(P.DEFECTS_EDIT_ALL):
        return True
    if d.status.is_closed or not user.has_permission(P.DEFECTS_CREATE):
        return False
    # Any tester with project access may edit open defects (every change records actor in DefectHistory).
    return True


def _can_assign_developer(db: Session, user: User, d: Defect | None) -> bool:
    if user.has_permission(P.DEFECTS_ASSIGN):
        return True
    rule = get_setting(db, "assignment_rules").get("testers_can_assign_developer", True)
    if not (rule and user.has_permission(P.DEFECTS_CREATE)):
        return False
    return d is None or not d.status.is_closed


def _allowed_transitions(db: Session, user: User, d: Defect) -> list[WorkflowTransition]:
    rules = list(db.scalars(select(WorkflowTransition).where(WorkflowTransition.from_status_id == d.status_id)).unique())
    out = [r for r in rules if (_role(user) in r.allowed_roles or (user.is_admin and "ADMIN" in r.allowed_roles)) and r.to_status.is_active]
    return sorted(out, key=lambda r: r.to_status.sort_order)


def _project_members(db: Session, project_id: int, member_role: str) -> list[User]:
    return list(db.scalars(
        select(User).join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == project_id, ProjectMember.member_role == member_role, User.is_active)
    ).unique())


def _developer_recipients(db: Session, d: Defect) -> list[User]:
    """Return all active developer accounts in the project (plus linked developer if active)."""
    devs = _project_members(db, d.project_id, "DEVELOPER")
    if d.assigned_developer and d.assigned_developer.is_active and d.assigned_developer not in devs:
        devs.append(d.assigned_developer)
    return devs


def _default_developer(db: Session, project_id: int) -> User | None:
    """Return the project's active shared developer account (or the active DEVELOPER account)."""
    return db.scalar(
        select(User).join(ProjectMember, ProjectMember.user_id == User.id)
        .where(ProjectMember.project_id == project_id, ProjectMember.member_role == "DEVELOPER", User.is_active)
        .order_by(User.id).limit(1)
    ) or db.scalar(
        select(User).join(Role).where(Role.code == "DEVELOPER", User.is_active).order_by(User.id).limit(1)
    )


def match_user(db: Session, name: str | None, role_codes: tuple[str, ...]) -> User | None:
    """Link a typed name to an active account (case-insensitive) so that person gets notifications and access."""
    if not name:
        return None
    return db.scalar(select(User).join(Role).where(
        func.lower(func.trim(User.full_name)) == name.strip().lower(), User.is_active, Role.code.in_(role_codes)
    ).order_by(User.id).limit(1))


def match_module(project: Project, name: str | None) -> ProjectModule | None:
    if not name:
        return None
    return next((m for m in project.modules if m.name.lower() == name.strip().lower()), None)


TESTER_ROLES = ("TESTER", "TEST_LEAD", "ADMIN")
DEVELOPER_ROLES = ("DEVELOPER",)


def _validate_priority(db: Session, priority_id: int) -> Priority:
    p = db.get(Priority, priority_id)
    if p is None or not p.is_active:
        raise HTTPException(422, detail=[{"loc": ["body", "priority_id"], "msg": "Choose a valid priority."}])
    return p


# ---------------------------------------------------------------- ID generation

def _format_defect_code(project_code: str, fmt: dict, number: int) -> str:
    sep, infix, pad = fmt.get("separator", "-"), fmt.get("infix", "DEF"), int(fmt.get("padding", 3))
    return sep.join([project_code] + ([infix] if infix else []) + [str(number).zfill(pad)])


def _parse_defect_number(code: str, sep: str) -> int | None:
    tail = code.rsplit(sep, 1)[-1] if sep and sep in code else code
    return int(tail) if tail.isdigit() else None


def _resequence_project_defects(db: Session, project_id: int) -> int:
    """Renumber all active defects in a project sequentially (1..N) by creation order (id ASC)."""
    project = db.scalar(select(Project).where(Project.id == project_id).with_for_update())
    if project is None:
        return 0
    fmt = get_setting(db, "defect_id_format")
    active = list(db.scalars(
        select(Defect).where(Defect.project_id == project_id, Defect.is_deleted.is_(False)).order_by(Defect.id.asc())
    ).unique())
    if not active:
        project.last_defect_number = 0
        return 0

    targets = [(d, _format_defect_code(project.code, fmt, idx)) for idx, d in enumerate(active, start=1)]
    changed = [(d, code) for d, code in targets if d.defect_code != code]
    if changed:
        # Two-pass rename avoids UNIQUE constraint collisions when shifting numbers down.
        for d, _ in changed:
            d.defect_code = f"__TMP_{d.id}"
        db.flush()
        for d, code in changed:
            d.defect_code = code
        db.flush()

    project.last_defect_number = len(active)
    return len(active)


def next_defect_code(db: Session, project_id: int) -> str:
    """Assign the next sequential defect number (max active + 1) while locking the project row."""
    project = db.scalar(select(Project).where(Project.id == project_id).with_for_update())
    fmt = get_setting(db, "defect_id_format")
    sep = fmt.get("separator", "-")

    active_codes = list(db.scalars(
        select(Defect.defect_code).where(Defect.project_id == project_id, Defect.is_deleted.is_(False))
    ))
    used = {n for c in active_codes if (n := _parse_defect_number(c, sep)) is not None}
    number = max(used, default=0) + 1
    project.last_defect_number = number
    return _format_defect_code(project.code, fmt, number)


# ---------------------------------------------------------------- create / update / delete

def create_defect(db: Session, user: User, body: DefectCreate, commit: bool = True) -> Defect:
    if not user.has_permission(P.DEFECTS_CREATE):
        raise HTTPException(403, "Your role can't log defects.")
    if not body.tester_name and _role(user) == "TESTER":
        body.tester_name = user.full_name  # a tester logging a defect is the default tester
    missing = [{"loc": ["body", f], "msg": f"{label} is required."} for f, label in REQUIRED_ON_CREATE.items() if getattr(body, f) in (None, "")]
    if missing:
        raise HTTPException(422, detail=missing)

    project = db.get(Project, body.project_id)
    ids = accessible_project_ids(db, user)
    if project is None or project.is_deleted or (ids is not None and project.id not in ids):
        raise HTTPException(422, detail=[{"loc": ["body", "project_id"], "msg": "Open a project you're assigned to and add the defect from there."}])
    if project.status != "Active":
        raise HTTPException(422, detail=[{"loc": ["body", "project_id"], "msg": "This project is inactive."}])
    priority = _validate_priority(db, body.priority_id)
    if body.developer_name and not _can_assign_developer(db, user, None):
        raise HTTPException(403, "Only a test lead can set the developer.")
    module = match_module(project, body.module_name)
    dev = match_user(db, body.developer_name, DEVELOPER_ROLES) if body.developer_name else None
    tester = match_user(db, body.tester_name, TESTER_ROLES)

    d = Defect(
        defect_code=next_defect_code(db, project.id), project_id=project.id,
        module_id=module.id if module else None, module_name=module.name if module else body.module_name,
        summary=body.summary, description=body.description, environment=body.environment,
        application_url=body.application_url, priority_id=priority.id, severity=body.severity or "Medium",
        release=body.release, testing_phase=body.testing_phase, rca=body.rca, source=(body.source or "QA").upper(),
        status_id=db.scalar(select(Status.id).where(Status.is_initial).order_by(Status.sort_order)) or status_by_code(db, "OPEN").id,
        created_by_id=user.id,
        developer_name=dev.full_name if dev else body.developer_name, assigned_developer_id=dev.id if dev else None,
        tester_name=tester.full_name if tester else body.tester_name, assigned_tester_id=tester.id if tester else None,
    )
    db.add(d)
    db.flush()
    history_service.record(db, d, user, "CREATED", note=d.summary)
    if d.developer_name:
        history_service.record(db, d, user, "ASSIGNMENT_CHANGED", "Developer", None, d.developer_name)
    history_service.record(db, d, user, "ASSIGNMENT_CHANGED", "Tester", None, d.tester_name)

    msg = f"{user.full_name} logged {d.defect_code} in {project.code} ({priority.name}): {d.summary}"
    notification_service.notify(db, [dev, tester], "defect_assigned", f"{d.defect_code} assigned to you", msg, d, exclude=user)
    leads = list(db.scalars(select(User).join(Role).where(Role.code.in_(("TEST_LEAD", "ADMIN")), User.is_active)).unique())
    extra_devs = _developer_recipients(db, d)
    notification_service.notify(db, [u for u in [*leads, *extra_devs] if u not in (dev, tester)], "defect_created",
                                f"New defect {d.defect_code}", msg, d, exclude=user)
    if commit:
        db.commit()
    return d


def update_defect(db: Session, user: User, defect_id: int, body: DefectUpdate) -> Defect:
    d = get_defect(db, user, defect_id)
    fields = body.model_fields_set
    content = (set(CONTENT_FIELDS) | {"priority_id"}) & fields
    if content and not _can_edit(db, user, d):
        raise HTTPException(403, "You can't edit this defect.")

    changed_content = False
    for f in content & set(CONTENT_FIELDS):
        new = getattr(body, f)
        if f in REQUIRED_ON_CREATE and not new:
            raise HTTPException(422, detail=[{"loc": ["body", f], "msg": f"{CONTENT_FIELDS[f]} is required."}])
        if f == "module_name":
            m = match_module(d.project, new)
            new = m.name if m else new
            d.module_id = m.id if m else None
        old = getattr(d, f)
        if new != old:
            setattr(d, f, new)
            history_service.record(db, d, user, "FIELD_UPDATED", CONTENT_FIELDS[f], old, new)
            changed_content = True

    if "priority_id" in content and body.priority_id and body.priority_id != d.priority_id:
        p = _validate_priority(db, body.priority_id)
        history_service.record(db, d, user, "PRIORITY_CHANGED", "Priority", d.priority.name, p.name)
        d.priority_id = p.id
        changed_content = True

    recipients = []
    if "developer_name" in fields and (body.developer_name or None) != d.developer_name:
        if not _can_assign_developer(db, user, d):
            raise HTTPException(403, "Only a test lead can change the developer.")
        dev = match_user(db, body.developer_name, DEVELOPER_ROLES)
        new = dev.full_name if dev else body.developer_name
        history_service.record(db, d, user, "ASSIGNMENT_CHANGED", "Developer", d.developer_name, new)
        d.developer_name, d.assigned_developer_id = new, dev.id if dev else None
        recipients.extend([dev] if dev else (_developer_recipients(db, d) if new else []))

    if "tester_name" in fields and (body.tester_name or None) != d.tester_name:
        if not (user.has_permission(P.DEFECTS_ASSIGN) or _can_edit(db, user, d)):
            raise HTTPException(403, "You can't change the tester.")
        if not body.tester_name:
            raise HTTPException(422, detail=[{"loc": ["body", "tester_name"], "msg": "Tester name is required."}])
        tester = match_user(db, body.tester_name, TESTER_ROLES)
        new = tester.full_name if tester else body.tester_name
        history_service.record(db, d, user, "ASSIGNMENT_CHANGED", "Tester", d.tester_name, new)
        d.tester_name, d.assigned_tester_id = new, tester.id if tester else None
        recipients.append(tester)

    db.flush()
    if recipients:
        notification_service.notify(db, recipients, "defect_assigned", f"{d.defect_code} assigned to you",
                                    f"{user.full_name} assigned you {d.defect_code}: {d.summary}", d, exclude=user)
    elif changed_content:
        notification_service.notify(db, _developer_recipients(db, d), "defect_assigned", f"{d.defect_code} updated",
                                    f"{user.full_name} updated {d.defect_code}: {d.summary}", d, exclude=user)
    db.commit()
    db.refresh(d)
    return d


def _require_delete(user: User) -> None:
    # Enforced here on the server; hiding buttons in the UI is only a convenience.
    if not user.has_permission(P.RECORDS_DELETE):
        raise HTTPException(403, "Only an admin can delete records.")


def delete_defect(db: Session, user: User, defect_id: int) -> None:
    _require_delete(user)
    d = get_defect(db, user, defect_id)
    orig_code = d.defect_code
    d.is_deleted, d.deleted_at, d.deleted_by_id = True, now(), user.id
    # Free the original defect_code, then renumber remaining active defects sequentially (1..N).
    d.defect_code = f"{orig_code}#DEL{d.id}"[:30]
    history_service.record(db, d, user, "DELETED", "Defect ID", orig_code, None, note=d.summary)
    db.flush()
    _resequence_project_defects(db, d.project_id)
    db.commit()


def restore_defect(db: Session, user: User, defect_id: int) -> Defect:
    _require_delete(user)
    d = db.get(Defect, defect_id)
    if d is None or not d.is_deleted:
        raise HTTPException(404, "Deleted defect not found.")
    if d.project.is_deleted:
        raise HTTPException(409, f"Restore project {d.project.code} first.")
    d.defect_code = next_defect_code(db, d.project_id)
    d.is_deleted, d.deleted_at, d.deleted_by_id = False, None, None
    history_service.record(db, d, user, "RESTORED", "Defect ID", None, d.defect_code, note=d.summary)
    db.commit()
    return d


def deleted_defects(db: Session, user: User) -> list[Defect]:
    _require_delete(user)
    cutoff = now() - timedelta(days=30)
    return list(
        db.scalars(
            select(Defect)
            .where(Defect.is_deleted, or_(Defect.deleted_at >= cutoff, Defect.deleted_at.is_(None)))
            .order_by(Defect.deleted_at.desc().nulls_last())
        ).unique()
    )


# ---------------------------------------------------------------- workflow

def _claim_developer_on_response(db: Session, user: User, d: Defect) -> None:
    """When a developer responds (status change, comment, or attachment), record them as the defect's developer."""
    if _role(user) != "DEVELOPER":
        return
    if d.assigned_developer_id == user.id and d.developer_name == user.full_name:
        return
    old_name = d.developer_name
    d.assigned_developer_id = user.id
    d.developer_name = user.full_name
    history_service.record(db, d, user, "ASSIGNMENT_CHANGED", "Developer", old_name, user.full_name)


def _apply_transition(db: Session, user: User, d: Defect, to_status_id: int, comment: str | None, action: str = "STATUS_CHANGED") -> None:
    rule = db.scalar(select(WorkflowTransition).where(
        WorkflowTransition.from_status_id == d.status_id, WorkflowTransition.to_status_id == to_status_id))
    target = db.get(Status, to_status_id)
    if rule is None or target is None:
        raise HTTPException(409, f"A defect can't move from {d.status.name} to {target.name if target else 'that status'}.")
    if rule not in _allowed_transitions(db, user, d):
        raise HTTPException(403, f"Your role can't move a defect from {d.status.name} to {target.name}.")
    comment = (comment or "").strip() or None
    if rule.requires_comment and not comment:
        raise HTTPException(422, detail=[{"loc": ["body", "comment"], "msg": f"Add a comment to move this defect to {target.name}."}])

    old = d.status
    d.status_id = target.id
    if target.code == "READY_FOR_RETEST":
        d.fixed_at = now()
    if target.is_closed:
        d.closed_at = now()
    elif old.is_closed:
        d.closed_at = None
    history_service.record(db, d, user, action, "Status", old.name, target.name, note=comment)
    _claim_developer_on_response(db, user, d)
    db.flush()
    db.refresh(d)

    msg = f"{user.full_name} moved {d.defect_code} from {old.name} to {target.name}."
    if comment:
        msg += f" Comment: {comment[:300]}"
    if target.code == "READY_FOR_RETEST":
        tester_targets = [u for u in (d.assigned_tester, d.created_by) if u and u.is_active and u.role.code != "DEVELOPER"]
        if not tester_targets:
            tester_targets = _project_members(db, d.project_id, "TESTER")
        notification_service.notify(db, tester_targets, "ready_for_retest",
                                    f"{d.defect_code} is ready for retest", msg, d, exclude=user)
    elif action == "RETEST_FAILED" or target.code == "REOPENED":
        leads = list(db.scalars(select(User).join(Role).where(Role.code.in_(("TEST_LEAD", "ADMIN")), User.is_active)).unique())
        notification_service.notify(db, [*_developer_recipients(db, d), *leads], "retest_failed",
                                    f"{d.defect_code} failed retest and moved back to Open", msg, d, exclude=user)
    else:
        notification_service.notify(db, [*_developer_recipients(db, d), d.assigned_tester, d.created_by], "status_changed",
                                    f"{d.defect_code} is now {target.name}", msg, d, exclude=user)


def transition(db: Session, user: User, defect_id: int, to_status_id: int, comment: str | None) -> Defect:
    d = get_defect(db, user, defect_id)
    _apply_transition(db, user, d, to_status_id, comment)
    db.commit()
    return d


RETEST_OUTCOME = {
    "PASS": ("CLOSED", "Retest passed", "RETEST_PASSED"),
    "ACCEPT": ("ACCEPTED", "Developer explanation accepted", "RETEST_ACCEPTED"),
    "FAIL": ("REOPENED", "Reopened", "RETEST_FAILED"),
}


def retest(
    db: Session, user: User, defect_id: int, result: str, comments: str,
    files: list[UploadFile] | None = None,
) -> Defect:
    if not user.has_permission(P.DEFECTS_RETEST):
        raise HTTPException(403, "Your role can't retest defects.")
    d = get_defect(db, user, defect_id)
    if d.status.code != "READY_FOR_RETEST":
        raise HTTPException(409, f"{d.defect_code} isn't waiting for retest (it's {d.status.name}). Refresh the list.")
    status_code, label, action = RETEST_OUTCOME[result]
    target = status_by_code(db, status_code)
    written: list[Path] = []
    try:
        db.add(RetestRecord(defect_id=d.id, tester_id=user.id, result=result, comments=comments))
        if files:
            c = DefectComment(defect_id=d.id, author_id=user.id, body=f"[{label}] {comments}")
            db.add(c)
            db.flush()
            _, written = _save_files(db, user, d, files, comment_id=c.id, allow_any_file=True)
        _apply_transition(db, user, d, target.id, f"{label}: {comments}", action=action)
        db.commit()
    except Exception:
        db.rollback()
        for p in written:
            p.unlink(missing_ok=True)
        raise
    return d


# ---------------------------------------------------------------- comments and attachments

BLOCKED_FILE_EXTS = {".exe", ".bat", ".cmd", ".sh", ".msi", ".ps1", ".vbs", ".scr", ".com"}


def _save_files(
    db: Session, user: User, d: Defect, files: list[UploadFile],
    *, comment_id: int | None = None, allow_any_file: bool = False,
) -> tuple[list[DefectAttachment], list[Path]]:
    rules = get_setting(db, "attachments")
    allowed, max_bytes = set(rules["allowed_types"]), int(rules["max_size_mb"]) * 1024 * 1024
    folder = Path(get_settings().upload_dir) / str(d.id)
    folder.mkdir(parents=True, exist_ok=True)
    saved, written = [], []
    for f in files:
        orig_name = (f.filename or "attachment").strip()
        suffix = Path(orig_name).suffix.lower()
        ctype = f.content_type or "application/octet-stream"
        if allow_any_file:
            if suffix in BLOCKED_FILE_EXTS:
                raise HTTPException(422, f"{orig_name}: executable files are not allowed.")
        elif ctype not in allowed:
            raise HTTPException(422, f"{orig_name}: only PNG, JPEG, GIF and WebP images are allowed.")
        data = f.file.read(max_bytes + 1)
        if len(data) > max_bytes:
            raise HTTPException(422, f"{orig_name} is larger than {rules['max_size_mb']} MB.")
        if not data:
            raise HTTPException(422, f"{orig_name} is empty.")
        ext = suffix or {"image/png": ".png", "image/jpeg": ".jpg", "image/gif": ".gif", "image/webp": ".webp"}.get(ctype, "")
        path = folder / f"{uuid.uuid4().hex}{ext}"
        path.write_bytes(data)
        written.append(path)
        name = (orig_name or f"attachment{ext}")[:255]
        a = DefectAttachment(
            defect_id=d.id, comment_id=comment_id, file_name=name, stored_path=str(path),
            content_type=ctype, size_bytes=len(data), file_data=data, uploaded_by_id=user.id,
        )
        db.add(a)
        saved.append(a)
        history_service.record(db, d, user, "ATTACHMENT_ADDED", "Discussion File" if comment_id else "Screenshot", None, name)
    return saved, written


def _notify_comment(
    db: Session, user: User, d: Defect, body: str,
    parent: DefectComment | None, mention_ids: list[int] | None, file_count: int = 0,
) -> None:
    snippet = body[:300] if body else f"Sent {file_count} file(s)"
    active_users = list(db.scalars(select(User).where(User.is_active)).unique())
    body_lower = body.lower()
    want_ids = set(mention_ids or [])
    mentioned = [
        u for u in active_users
        if u.id != user.id and (u.id in want_ids or f"@{u.full_name.lower()}" in body_lower)
    ]
    mentioned_ids = {u.id for u in mentioned}
    if mentioned:
        notification_service.notify(
            db, mentioned, "comment_mentioned",
            f"{user.full_name} mentioned you on {d.defect_code}", f"{user.full_name}: {snippet}", d, exclude=user,
        )

    reply_target = parent.author if (parent and parent.author and parent.author.id not in mentioned_ids and parent.author.id != user.id) else None
    if reply_target:
        notification_service.notify(
            db, [reply_target], "comment_replied",
            f"{user.full_name} replied to you on {d.defect_code}", f"{user.full_name}: {snippet}", d, exclude=user,
        )

    already_notified = mentioned_ids | ({reply_target.id} if reply_target else set())
    others = [u for u in [*_developer_recipients(db, d), d.assigned_tester, d.created_by] if u and u.id not in already_notified]
    notification_service.notify(db, others, "comment_added",
                                f"New discussion message on {d.defect_code}", f"{user.full_name}: {snippet}", d, exclude=user)


def add_comment(
    db: Session, user: User, defect_id: int, body: str,
    parent_id: int | None = None, mention_ids: list[int] | None = None,
) -> DefectComment:
    return add_comment_with_files(db, user, defect_id, body, [], parent_id=parent_id, mention_ids=mention_ids)


def add_comment_with_files(
    db: Session, user: User, defect_id: int, body: str, files: list[UploadFile],
    parent_id: int | None = None, mention_ids: list[int] | None = None,
) -> DefectComment:
    if not user.has_permission(P.DEFECTS_COMMENT):
        raise HTTPException(403, "Your role can't post in discussion.")
    clean_body = (body or "").strip()
    if not clean_body and not files:
        raise HTTPException(422, "Enter a message or attach at least one file.")
    d = get_defect(db, user, defect_id)
    parent = None
    if parent_id is not None:
        parent = db.get(DefectComment, parent_id)
        if parent is None or parent.is_deleted or parent.defect_id != d.id:
            raise HTTPException(404, "Parent message not found.")
    written: list[Path] = []
    try:
        c = DefectComment(defect_id=d.id, author_id=user.id, parent_id=parent_id, body=clean_body)
        db.add(c)
        db.flush()
        if files:
            _, written = _save_files(db, user, d, files, comment_id=c.id, allow_any_file=True)
        note_text = clean_body[:1000] if clean_body else f"Attached {len(files)} file(s)"
        history_service.record(db, d, user, "COMMENTED", note=note_text)
        _claim_developer_on_response(db, user, d)
        d.updated_at = now()
        db.flush()
        _notify_comment(db, user, d, clean_body, parent, mention_ids, file_count=len(files))
        db.commit()
        db.refresh(c)
    except Exception:
        db.rollback()
        for p in written:
            p.unlink(missing_ok=True)
        raise
    return c


def add_attachments(db: Session, user: User, defect_id: int, files: list[UploadFile]) -> list[DefectAttachment]:
    d = get_defect(db, user, defect_id)
    if not (_can_edit(db, user, d) or user.has_permission(P.DEFECTS_COMMENT)):
        raise HTTPException(403, "You can't add screenshots to this defect.")
    saved, written = [], []
    try:
        saved, written = _save_files(db, user, d, files)
        _claim_developer_on_response(db, user, d)
        d.updated_at = now()
        db.commit()
    except Exception:
        db.rollback()
        for p in written:
            p.unlink(missing_ok=True)
        raise
    return saved


def delete_comment(db: Session, user: User, comment_id: int) -> None:
    _require_delete(user)
    c = db.get(DefectComment, comment_id)
    if c is None or c.is_deleted:
        raise HTTPException(404, "Comment not found.")
    d = get_defect(db, user, c.defect_id)
    c.is_deleted, c.deleted_at, c.deleted_by_id = True, now(), user.id
    history_service.record(db, d, user, "COMMENT_DELETED", "Comment", c.body[:1000], None, note=f"Comment by {c.author.full_name}")
    db.commit()


def get_attachment(db: Session, user: User, attachment_id: int) -> DefectAttachment:
    a = db.get(DefectAttachment, attachment_id)
    if a is None or a.is_deleted:
        raise HTTPException(404, "Attachment not found.")
    get_defect(db, user, a.defect_id)
    return a


def delete_attachment(db: Session, user: User, attachment_id: int) -> None:
    a = get_attachment(db, user, attachment_id)
    if not (user.has_permission(P.RECORDS_DELETE) or a.uploaded_by_id == user.id):
        raise HTTPException(403, "Only the uploader or an admin can remove this screenshot.")
    d = db.get(Defect, a.defect_id)
    # Soft delete: the file and row are kept for audit; the screenshot is just hidden.
    a.is_deleted, a.deleted_at, a.deleted_by_id = True, now(), user.id
    history_service.record(db, d, user, "ATTACHMENT_REMOVED", "Screenshot", a.file_name, None)
    db.commit()


# ---------------------------------------------------------------- listing

SORTS = {
    "defect_code": Defect.id, "project": Project.code, "module": Defect.module_name, "summary": Defect.summary,
    "priority": Priority.sort_order, "severity": Defect.severity, "status": Status.sort_order, "developer": Defect.developer_name,
    "tester": Defect.tester_name, "created_at": Defect.created_at, "updated_at": Defect.updated_at,
}


def filtered_query(db: Session, user: User, f: dict) -> Select:
    stmt = (
        select(Defect)
        .join(Project, Project.id == Defect.project_id)
        .join(Priority, Priority.id == Defect.priority_id)
        .join(Status, Status.id == Defect.status_id)
        .where(Project.is_deleted.is_(False))
    )
    stmt = scope_defects(db, user, stmt)
    if q := (f.get("search") or "").strip():
        like = f"%{q}%"
        stmt = stmt.where(or_(Defect.defect_code.ilike(like), Defect.summary.ilike(like)))
    for key, col in (("project_id", Defect.project_id), ("priority_id", Defect.priority_id), ("severity", Defect.severity), ("testing_phase", Defect.testing_phase), ("rca", Defect.rca), ("source", Defect.source)):
        if f.get(key):
            stmt = stmt.where(col == (f[key].upper() if key == "source" else f[key]))
    for key, col in (("module", Defect.module_name), ("developer", Defect.developer_name), ("tester", Defect.tester_name)):
        if v := (f.get(key) or "").strip():
            stmt = stmt.where(col.ilike(f"%{v}%"))
    if f.get("status_id"):
        stmt = stmt.where(Defect.status_id.in_([int(s) for s in str(f["status_id"]).split(",") if s]))
    if f.get("status_code"):
        stmt = stmt.where(Status.code == f["status_code"])
    if f.get("open_only"):
        stmt = stmt.where(Status.is_closed.is_(False))
    if f.get("only_new"):
        from app.models import Notification
        stmt = stmt.where(
            Defect.id.in_(
                select(Notification.defect_id).where(
                    Notification.user_id == user.id,
                    Notification.is_read.is_(False),
                    Notification.defect_id.is_not(None),
                )
            )
        )
    if f.get("date_from"):
        stmt = stmt.where(Defect.created_at >= f["date_from"])
    if f.get("date_to"):
        stmt = stmt.where(Defect.created_at < f["date_to"])
    return stmt


def _age(d: Defect) -> tuple[int, bool]:
    end = d.closed_at or now()
    days = max(0, (end - d.created_at).days)
    return days, (not d.status.is_closed and days > d.priority.sla_days)


def to_list_item(d: Defect, cls=DefectListItem, **extra):
    days, breached = _age(d)
    return cls.model_validate({**{k: getattr(d, k) for k in cls.model_fields if hasattr(d, k)},
                               "age_days": days, "sla_breached": breached, **extra})


def list_defects(db: Session, user: User, f: dict, sort: str, order: str, page: int, page_size: int):
    stmt = filtered_query(db, user, f)
    total = db.scalar(select(func.count()).select_from(stmt.with_only_columns(Defect.id).order_by(None).subquery()))
    col = SORTS.get(sort, Defect.updated_at)
    direction = asc if order == "asc" else desc
    stmt = stmt.order_by(direction(col).nulls_last(), direction(Defect.id)).offset((page - 1) * page_size).limit(page_size)
    rows = list(db.scalars(stmt).unique())
    unread_ids = set()
    if rows:
        from app.models import Notification
        unread_ids = set(db.scalars(
            select(Notification.defect_id).where(
                Notification.user_id == user.id,
                Notification.is_read.is_(False),
                Notification.defect_id.in_([d.id for d in rows]),
            )
        ))
    items = [to_list_item(d, is_new=(d.id in unread_ids)) for d in rows]
    return items, total or 0


def pending_retest(db: Session, user: User, project_id: int | None) -> list[PendingRetestItem]:
    stmt = filtered_query(db, user, {"project_id": project_id, "status_code": "READY_FOR_RETEST"})
    defects = list(db.scalars(stmt.order_by(Priority.sort_order, Defect.fixed_at.asc().nulls_last())).unique())
    if not defects:
        return []
    ids = [d.id for d in defects]
    fails = dict(db.execute(select(RetestRecord.defect_id, func.count()).where(
        RetestRecord.defect_id.in_(ids), RetestRecord.result == "FAIL").group_by(RetestRecord.defect_id)).all())
    last = {}
    for r in db.scalars(select(RetestRecord).where(RetestRecord.defect_id.in_(ids)).order_by(RetestRecord.created_at)):
        last[r.defect_id] = r.result
    dev_comments = {}
    for c in db.scalars(
        select(DefectComment)
        .where(DefectComment.defect_id.in_(ids), DefectComment.is_deleted.is_(False))
        .order_by(DefectComment.created_at, DefectComment.id)
    ):
        if c.body and c.body.strip():
            dev_comments[c.defect_id] = c.body.strip()
    for h in db.scalars(
        select(DefectHistory)
        .where(
            DefectHistory.defect_id.in_(ids),
            DefectHistory.action == "STATUS_CHANGED",
            DefectHistory.new_value == "Ready for Retest",
        )
        .order_by(DefectHistory.created_at, DefectHistory.id)
    ):
        if h.note and h.note.strip():
            dev_comments[h.defect_id] = h.note.strip()
    return [
        to_list_item(
            d, PendingRetestItem,
            previous_failures=fails.get(d.id, 0),
            last_retest_result=last.get(d.id),
            developer_comment=dev_comments.get(d.id),
        )
        for d in defects
    ]


# ---------------------------------------------------------------- detail

def detail(db: Session, user: User, d: Defect) -> DefectDetail:
    history = list(db.scalars(select(DefectHistory).where(DefectHistory.defect_id == d.id)
                              .order_by(DefectHistory.created_at, DefectHistory.id)).unique())
    retests = list(db.scalars(select(RetestRecord).where(RetestRecord.defect_id == d.id).order_by(RetestRecord.created_at)).unique())
    can_edit = _can_edit(db, user, d)
    perms = DefectPermissions(
        can_edit=can_edit,
        can_assign_developer=_can_assign_developer(db, user, d),
        can_assign_tester=user.has_permission(P.DEFECTS_ASSIGN) or can_edit,
        can_delete=user.has_permission(P.RECORDS_DELETE),
        can_delete_comments=user.has_permission(P.RECORDS_DELETE),
        can_comment=user.has_permission(P.DEFECTS_COMMENT),
        can_retest=user.has_permission(P.DEFECTS_RETEST) and d.status.code == "READY_FOR_RETEST",
        can_upload=can_edit or user.has_permission(P.DEFECTS_COMMENT),
        transitions=[TransitionOption(to_status_id=r.to_status.id, name=r.to_status.name, code=r.to_status.code,
                                      color=r.to_status.color, requires_comment=r.requires_comment)
                     for r in _allowed_transitions(db, user, d)],
    )
    days, breached = _age(d)
    data = {k: getattr(d, k) for k in DefectDetail.model_fields if hasattr(d, k) and k not in ("history", "retests", "permissions")}
    return DefectDetail.model_validate({**data, "history": history, "retests": retests, "permissions": perms,
                                        "age_days": days, "sla_breached": breached})
