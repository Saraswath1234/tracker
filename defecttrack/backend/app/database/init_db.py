"""Create tables, seed reference data and apply upgrades. Safe to run repeatedly.

    python -m app.database.init_db                 # schema, reference data, admin, test lead, testers
    python -m app.database.init_db --demo          # also sample projects and demo developers

Upgrades in MIGRATIONS run once each; applied ones are recorded in application_settings
(key "schema_migrations"), so rerunning never repeats them or touches your data.
"""

import argparse
import os

from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

import app.models  # noqa: F401  (registers all tables)
from app.database.session import Base, SessionLocal, engine
from app.models import (
    ApplicationSetting, Defect, DefectAttachment, DefectComment, DefectHistory, Notification, Priority, Project,
    ProjectMember, ProjectModule, RetestRecord, Role, Status, User, WorkflowTransition,
)
from app.utilities.permissions import DEFAULT_ROLE_PERMISSIONS
from app.utilities.security import hash_password

ROLES = [
    ("ADMIN", "Admin", "Everything a test lead can do, plus deleting and restoring records."),
    ("TEST_LEAD", "Test Lead", "Full visibility. Manages projects, team, assignments, reports and settings."),
    ("TESTER", "Tester", "Creates defects, comments, and retests fixes in assigned projects."),
    ("DEVELOPER", "Developer", "Views project defects, works on fixes, and marks them ready for retest."),
]

PRIORITIES = [  # name, colour, order, SLA days
    ("High", "#DC6464", 1, 2),
    ("Medium", "#E6B94F", 2, 5),
    ("Low", "#E58B35", 3, 10),
]

STATUSES = [  # code, name, colour, order, initial, closed
    ("OPEN", "Open", "#4F7CAC", 1, True, False),
    ("IN_PROGRESS", "In Progress", "#7A6FD0", 2, False, False),
    ("READY_FOR_RETEST", "Ready for Retest", "#2F9C95", 3, False, False),
    ("ACCEPTED", "Accepted", "#5B9E6B", 4, False, False),
    ("REOPENED", "Reopened", "#B5527A", 5, False, False),
    ("CLOSED", "Closed", "#6B7A8C", 6, False, True),
    ("DEFERRED", "Deferred", "#64748B", 7, False, False),
]

LEADS = ["ADMIN", "TEST_LEAD"]
TRANSITIONS = [  # from, to, roles, requires comment
    ("OPEN", "READY_FOR_RETEST", ["DEVELOPER", *LEADS], True),
    ("OPEN", "DEFERRED", LEADS, True),
    ("ACCEPTED", "READY_FOR_RETEST", ["DEVELOPER", *LEADS], True),
    ("ACCEPTED", "DEFERRED", LEADS, True),
    ("ACCEPTED", "OPEN", ["TESTER", *LEADS], True),
    ("ACCEPTED", "CLOSED", ["TESTER", *LEADS], True),
    ("READY_FOR_RETEST", "CLOSED", ["TESTER", *LEADS], True),
    ("READY_FOR_RETEST", "ACCEPTED", ["TESTER", *LEADS], True),
    ("READY_FOR_RETEST", "OPEN", ["TESTER", *LEADS], True),
    ("CLOSED", "OPEN", ["TESTER", *LEADS], True),
    ("REOPENED", "READY_FOR_RETEST", ["DEVELOPER", *LEADS], True),
    ("REOPENED", "DEFERRED", LEADS, True),
    ("DEFERRED", "OPEN", ["TESTER", *LEADS], False),
    ("DEFERRED", "READY_FOR_RETEST", ["DEVELOPER", *LEADS], True),
]

TEAM_TESTERS = ["Varsha", "Sivasri", "Saraswathi", "Akilesh", "Sakthibalaji", "Sree Gousalya"]
IITM_TESTERS = [
    ("Varsha Eswaran", "varsha_eswaran@iitmpravartak.net"),
    ("Sivasrigananapathi Sundaram", "sivasrigananapathi.sundaram@iitmpravartak.net"),
    ("Sakthibalaji M", "sakthibalaji.m@iitmpravartak.net"),
    ("Akilesh Thankathurai", "akilesh.thankathurai@iitmpravartak.net"),
    ("Barrehannahhavilah Mani", "barrehannahhavilah.mani@iitmpravartak.net"),
    ("Sree Gousalya V", "sreegousalya.v@iitmpravartak.net"),
    ("Saraswathi Karunanidhi", "saraswathi.karunanidhi@iitmpravartak.net"),
]
SHARED_DEVELOPER_EMAIL = "developer@defecttrack.local"
SHARED_DEVELOPER_NAME = "Developer"
LEGACY_DEMO_DEVELOPERS = ("karthik@defecttrack.local", "divya@defecttrack.local")

SETTINGS = {
    "defect_id_format": ({"separator": "-", "infix": "DEF", "padding": 3}, "Defect IDs look like CAG-DEF-001."),
    "reminders": ({"enabled": True, "frequency_hours": 24, "pending_retest_days": 2}, "Reminder alerts for defects past SLA and fixes waiting for retest."),
    "assignment_rules": ({"testers_can_assign_developer": True}, "Whether testers may enter the developer when logging a defect."),
    "notifications": (
        {
            "email_enabled": False,
            "events": {
                "defect_created": True, "defect_assigned": True, "status_changed": True, "comment_added": True,
                "retest_failed": True, "ready_for_retest": True, "sla_breached": True, "retest_reminder": True,
            },
        },
        "Which events create notifications, and whether email is sent.",
    ),
    "attachments": ({"max_size_mb": 10, "allowed_types": ["image/png", "image/jpeg", "image/gif", "image/webp"]}, "Screenshot upload rules."),
    "environments": (["Development", "QA", "Staging", "UAT", "Production"], "Environment options on the defect form."),
    "ai_features": ({"enabled": False}, "Optional AI features. Off by default; nothing depends on them."),
}


def _get_or_create(db: Session, model, lookup: dict, values: dict):
    obj = db.scalar(select(model).filter_by(**lookup))
    if obj is None:
        obj = model(**lookup, **values)
        db.add(obj)
        db.flush()
    return obj


def _email_for(name: str) -> str:
    return name.lower().replace(" ", "") + "@defecttrack.local"


def seed_reference(db: Session) -> None:
    for code, name, desc in ROLES:
        _get_or_create(db, Role, {"code": code}, {"name": name, "description": desc, "permissions": DEFAULT_ROLE_PERMISSIONS[code]})
    for name, color, order, sla in PRIORITIES:
        _get_or_create(db, Priority, {"name": name}, {"color": color, "sort_order": order, "sla_days": sla})
    statuses = {}
    for code, name, color, order, initial, closed in STATUSES:
        statuses[code] = _get_or_create(
            db, Status, {"code": code},
            {"name": name, "color": color, "sort_order": order, "is_initial": initial, "is_closed": closed, "is_system": True},
        )
    if not db.scalar(select(WorkflowTransition.id).limit(1)):  # only on a brand-new database
        for frm, to, roles, needs_comment in TRANSITIONS:
            db.add(WorkflowTransition(from_status_id=statuses[frm].id, to_status_id=statuses[to].id,
                                      allowed_roles=roles, requires_comment=needs_comment))
    for key, (value, desc) in SETTINGS.items():
        _get_or_create(db, ApplicationSetting, {"key": key}, {"value": value, "description": desc})


def seed_lead(db: Session) -> None:
    email = os.getenv("ADMIN_EMAIL", "lead@defecttrack.local")
    if db.scalar(select(User).where(User.email == email)):
        return
    role = db.scalar(select(Role).where(Role.code == "TEST_LEAD"))
    db.add(User(full_name=os.getenv("ADMIN_NAME", "Test Lead"), email=email,
                password_hash=hash_password(os.getenv("ADMIN_PASSWORD", "ChangeMe123!")), role_id=role.id))
    print(f"Created test lead account: {email}")


# ---------------------------------------------------------------- one-time upgrades

def m001_columns(db: Session) -> None:
    """Typed module/developer/tester names, soft-delete columns, project-level history."""
    for sql in [
        "ALTER TABLE defects ADD COLUMN IF NOT EXISTS module_name VARCHAR(120)",
        "ALTER TABLE defects ADD COLUMN IF NOT EXISTS developer_name VARCHAR(120)",
        "ALTER TABLE defects ADD COLUMN IF NOT EXISTS tester_name VARCHAR(120)",
        "ALTER TABLE defects ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
        "ALTER TABLE defects ADD COLUMN IF NOT EXISTS deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false",
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
        "ALTER TABLE projects ADD COLUMN IF NOT EXISTS deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE defect_comments ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false",
        "ALTER TABLE defect_comments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
        "ALTER TABLE defect_comments ADD COLUMN IF NOT EXISTS deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE defect_attachments ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false",
        "ALTER TABLE defect_attachments ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ",
        "ALTER TABLE defect_attachments ADD COLUMN IF NOT EXISTS deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL",
        "ALTER TABLE defect_history ALTER COLUMN defect_id DROP NOT NULL",
        "ALTER TABLE defect_history ADD COLUMN IF NOT EXISTS project_id INTEGER REFERENCES projects(id) ON DELETE CASCADE",
        "CREATE INDEX IF NOT EXISTS ix_defect_history_project ON defect_history (project_id)",
        # Copy existing selections into the new text fields so no information is lost.
        "UPDATE defects d SET module_name = m.name FROM project_modules m WHERE d.module_id = m.id AND d.module_name IS NULL",
        "UPDATE defects d SET developer_name = u.full_name FROM users u WHERE d.assigned_developer_id = u.id AND d.developer_name IS NULL",
        "UPDATE defects d SET tester_name = u.full_name FROM users u WHERE d.assigned_tester_id = u.id AND d.tester_name IS NULL",
    ]:
        db.execute(text(sql))


def m002_admin(db: Session) -> None:
    """Admin role in every workflow rule test leads have, plus the first admin account."""
    for t in db.scalars(select(WorkflowTransition)).unique():
        if "TEST_LEAD" in t.allowed_roles and "ADMIN" not in t.allowed_roles:
            t.allowed_roles = [*t.allowed_roles, "ADMIN"]
    email = os.getenv("ADMIN_USER_EMAIL", "admin@defecttrack.local")
    if not db.scalar(select(User).where(User.email == email)):
        role = db.scalar(select(Role).where(Role.code == "ADMIN"))
        db.add(User(full_name=os.getenv("ADMIN_USER_NAME", "Admin"), email=email,
                    password_hash=hash_password(os.getenv("ADMIN_USER_PASSWORD", "Admin@123")), role_id=role.id))
        print(f"Created admin account: {email}")


def m003_team_testers(db: Session) -> None:
    """The six testers, as sign-in accounts added to every project."""
    role = db.scalar(select(Role).where(Role.code == "TESTER"))
    projects = list(db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique())
    for name in TEAM_TESTERS:
        user = db.scalar(select(User).where(User.email == _email_for(name)))
        if user is None:
            user = User(full_name=name, email=_email_for(name), password_hash=hash_password(os.getenv("TESTER_PASSWORD", "Tester@123")), role_id=role.id)
            db.add(user)
            db.flush()
        for p in projects:
            _get_or_create(db, ProjectMember, {"project_id": p.id, "user_id": user.id, "member_role": "TESTER"}, {})
    print(f"Testers ready: {', '.join(TEAM_TESTERS)} (password Tester@123 unless TESTER_PASSWORD was set)")


def m004_accepted_status(db: Session) -> None:
    """Optional 'Accepted' step: a developer acknowledges a valid defect before starting work."""
    accepted = _get_or_create(db, Status, {"code": "ACCEPTED"}, {"name": "Accepted", "color": "#3E8E5E", "sort_order": 2})
    for s in db.scalars(select(Status).where(Status.sort_order >= 2, Status.id != accepted.id)):
        s.sort_order += 1
    codes = {s.code: s for s in db.scalars(select(Status))}
    for frm, to in (("OPEN", "ACCEPTED"), ("ACCEPTED", "IN_PROGRESS")):
        _get_or_create(db, WorkflowTransition, {"from_status_id": codes[frm].id, "to_status_id": codes[to].id},
                       {"allowed_roles": ["DEVELOPER", *LEADS], "requires_comment": False})


def m005_notification_events(db: Session) -> None:
    row = db.scalar(select(ApplicationSetting).where(ApplicationSetting.key == "notifications"))
    if row and "defect_created" not in row.value.get("events", {}):
        row.value = {**row.value, "events": {**row.value.get("events", {}), "defect_created": True}}


def _ensure_shared_developer(db: Session) -> User:
    role = db.scalar(select(Role).where(Role.code == "DEVELOPER"))
    dev = db.scalar(select(User).where(User.email == SHARED_DEVELOPER_EMAIL))
    if dev is None:
        dev = User(
            full_name=SHARED_DEVELOPER_NAME,
            email=SHARED_DEVELOPER_EMAIL,
            password_hash=hash_password(os.getenv("DEVELOPER_PASSWORD", "Developer@123")),
            role_id=role.id,
        )
        db.add(dev)
        db.flush()
    else:
        dev.is_active = True
        dev.role_id = role.id
    return dev


def m006_shared_developer(db: Session) -> None:
    """Single shared developer credential (developer@defecttrack.local) for concurrent developer access."""
    dev = _ensure_shared_developer(db)
    for p in db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique():
        _get_or_create(db, ProjectMember, {"project_id": p.id, "user_id": dev.id, "member_role": "DEVELOPER"}, {})
    for email in LEGACY_DEMO_DEVELOPERS:
        old = db.scalar(select(User).where(User.email == email))
        if old is not None:
            old.is_active = False
            for m in db.scalars(select(ProjectMember).where(ProjectMember.user_id == old.id)).unique():
                db.delete(m)
    print(f"Shared developer account ready: {SHARED_DEVELOPER_EMAIL} (password Developer@123 unless DEVELOPER_PASSWORD was set)")


def m007_direct_close_workflow(db: Session) -> None:
    """Replace In Progress with direct Close (Ready for Retest) for developers, and move failed retests back to Open."""
    codes = {s.code: s for s in db.scalars(select(Status))}
    in_prog = codes.get("IN_PROGRESS")
    reopened = codes.get("REOPENED")
    # Remove In Progress transitions and Ready for Retest -> Reopened.
    for t in list(db.scalars(select(WorkflowTransition)).unique()):
        if (in_prog and (t.from_status_id == in_prog.id or t.to_status_id == in_prog.id)) or (
            reopened and t.from_status_id == codes["READY_FOR_RETEST"].id and t.to_status_id == reopened.id
        ):
            db.delete(t)
    db.flush()
    for frm, to, roles, needs_comment in TRANSITIONS:
        if frm in codes and to in codes:
            _get_or_create(db, WorkflowTransition, {"from_status_id": codes[frm].id, "to_status_id": codes[to].id},
                           {"allowed_roles": roles, "requires_comment": needs_comment})


def m008_iitm_testers(db: Session) -> None:
    """Create the seven IITM Pravartak tester credentials and add them to all projects."""
    role = db.scalar(select(Role).where(Role.code == "TESTER"))
    projects = list(db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique())
    pw_hash = hash_password(os.getenv("TESTER_PASSWORD", "Tester@123"))
    for full_name, email in IITM_TESTERS:
        user = db.scalar(select(User).where(User.email == email))
        if user is None:
            user = User(full_name=full_name, email=email, password_hash=pw_hash, role_id=role.id)
            db.add(user)
            db.flush()
        else:
            user.full_name = full_name
            user.role_id = role.id
            user.is_active = True
        for p in projects:
            _get_or_create(db, ProjectMember, {"project_id": p.id, "user_id": user.id, "member_role": "TESTER"}, {})
    print(f"IITM testers ready: {len(IITM_TESTERS)} accounts (password Tester@123 unless TESTER_PASSWORD was set)")


def m009_developer_send_to_retest(db: Session) -> None:
    """Remove Open -> Accepted so developers send comments directly to tester for retest."""
    codes = {s.code: s for s in db.scalars(select(Status))}
    if "OPEN" in codes and "ACCEPTED" in codes:
        for t in list(db.scalars(select(WorkflowTransition).where(
            WorkflowTransition.from_status_id == codes["OPEN"].id,
            WorkflowTransition.to_status_id == codes["ACCEPTED"].id,
        )).unique()):
            db.delete(t)
    db.flush()
    for frm, to, roles, needs_comment in TRANSITIONS:
        if frm in codes and to in codes:
            _get_or_create(db, WorkflowTransition, {"from_status_id": codes[frm].id, "to_status_id": codes[to].id},
                           {"allowed_roles": roles, "requires_comment": needs_comment})


def m010_project_developers(db: Session) -> None:
    """Create isolated per-project developer credentials (developer@<code>) for every project."""
    from app.services.project_service import ensure_project_developer

    old_shared = db.scalar(select(User).where(User.email == SHARED_DEVELOPER_EMAIL))
    created = []
    for p in db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique():
        dev = ensure_project_developer(db, p)
        created.append(dev.email)
        for d in db.scalars(select(Defect).where(Defect.project_id == p.id)).unique():
            if d.assigned_developer_id is None or (old_shared and d.assigned_developer_id == old_shared.id):
                d.assigned_developer_id = dev.id
                if not d.developer_name or d.developer_name == SHARED_DEVELOPER_NAME:
                    d.developer_name = dev.full_name
    if old_shared is not None:
        old_shared.is_active = False
        for m in db.scalars(select(ProjectMember).where(ProjectMember.user_id == old_shared.id)).unique():
            db.delete(m)
    print(f"Project-wise developers ready: {', '.join(created)} (password Developer@123 unless DEVELOPER_PASSWORD was set)")


def m011_cleanup_team_and_add_akilesh(db: Session) -> None:
    """Remove legacy placeholder accounts and Thiruvikraman GS; add Akilesh Thankathurai."""
    from sqlalchemy import delete, update

    role = db.scalar(select(Role).where(Role.code == "TESTER"))
    projects = list(db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique())
    pw_hash = hash_password(os.getenv("TESTER_PASSWORD", "Tester@123"))
    for full_name, email in IITM_TESTERS:
        u = db.scalar(select(User).where(User.email == email))
        if u is None:
            u = User(full_name=full_name, email=email, password_hash=pw_hash, role_id=role.id)
            db.add(u)
            db.flush()
        else:
            u.full_name = full_name
            u.role_id = role.id
            u.is_active = True
        for p in projects:
            _get_or_create(db, ProjectMember, {"project_id": p.id, "user_id": u.id, "member_role": "TESTER"}, {})

    by_email = {u.email.lower(): u for u in db.scalars(select(User)).unique()}
    fallback = by_email.get("admin@defecttrack.local") or by_email.get("lead@defecttrack.local")
    cag_dev = by_email.get("developer@cag") or fallback
    replacements = {
        "varsha@defecttrack.local": by_email.get("varsha_eswaran@iitmpravartak.net"),
        "sivasri@defecttrack.local": by_email.get("sivasrigananapathi.sundaram@iitmpravartak.net"),
        "saraswathi@defecttrack.local": by_email.get("saraswathi.karunanidhi@iitmpravartak.net"),
        "akilesh@defecttrack.local": by_email.get("akilesh.thankathurai@iitmpravartak.net"),
        "sakthibalaji@defecttrack.local": by_email.get("sakthibalaji.m@iitmpravartak.net"),
        "sreegousalya@defecttrack.local": by_email.get("sreegousalya.v@iitmpravartak.net"),
        "thiruvikraman.gs@iitmpravartak.net": by_email.get("akilesh.thankathurai@iitmpravartak.net"),
        "developer@defecttrack.local": cag_dev,
        "karthik@defecttrack.local": cag_dev,
        "divya@defecttrack.local": cag_dev,
    }
    if varsha_new := replacements["varsha@defecttrack.local"]:
        db.execute(update(Defect).where(Defect.tester_name == "Varsha").values(tester_name=varsha_new.full_name))

    for old_email, target in replacements.items():
        old = by_email.get(old_email)
        rep = target or fallback
        if old is None or rep is None or old.id == rep.id:
            continue
        for model, col in (
            (Defect, "created_by_id"), (Defect, "assigned_tester_id"), (Defect, "assigned_developer_id"), (Defect, "deleted_by_id"),
            (DefectComment, "author_id"), (DefectComment, "deleted_by_id"),
            (DefectAttachment, "uploaded_by_id"), (DefectAttachment, "deleted_by_id"),
            (DefectHistory, "actor_id"), (RetestRecord, "tester_id"),
            (Project, "deleted_by_id"), (ApplicationSetting, "updated_by_id"),
        ):
            db.execute(update(model).where(getattr(model, col) == old.id).values(**{col: rep.id}))
        db.execute(delete(ProjectMember).where(ProjectMember.user_id == old.id))
        db.execute(delete(Notification).where(Notification.user_id == old.id))
        db.execute(delete(User).where(User.id == old.id))
    print("Team members cleaned up and akilesh.thankathurai@iitmpravartak.net added.")


def m012_clean_active_statuses(db: Session) -> None:
    """Deactivate unused statuses (Accepted, In Progress, Reopened) and order the active workflow statuses."""
    codes = {s.code: s for s in db.scalars(select(Status))}
    open_s = codes.get("OPEN")
    for unused_code, order in (("ACCEPTED", 4), ("IN_PROGRESS", 5), ("REOPENED", 6)):
        s = codes.get(unused_code)
        if s is not None:
            if open_s is not None:
                for d in db.scalars(select(Defect).where(Defect.status_id == s.id)).unique():
                    d.status_id = open_s.id
            s.is_active = False
            s.is_system = False
            s.sort_order = order
    for active_code, order in (("OPEN", 1), ("READY_FOR_RETEST", 2), ("CLOSED", 3)):
        if s := codes.get(active_code):
            s.is_active = True
            s.is_system = True
            s.sort_order = order


def m013_prune_unassigned_notifications(db: Session) -> None:
    """Remove notifications for defects in projects a non-lead user is not a member of."""
    from app.services.project_access import accessible_project_ids
    from app.utilities.permissions import PROJECTS_VIEW_ALL

    for n in list(db.scalars(select(Notification).where(Notification.defect_id.is_not(None))).unique()):
        u = db.get(User, n.user_id)
        d = db.get(Defect, n.defect_id)
        if u is None or d is None:
            continue
        if not u.has_permission(PROJECTS_VIEW_ALL):
            ids = accessible_project_ids(db, u) or []
            if d.project_id not in ids:
                db.delete(n)


def m014_tester_three_buttons(db: Session) -> None:
    """Enable Open, Accept (Accepted), and Closed options for tester retests."""
    for sql in (
        "ALTER TABLE retest_records DROP CONSTRAINT IF EXISTS ck_retest_result",
        "ALTER TABLE retest_records ADD CONSTRAINT ck_retest_result CHECK (result IN ('PASS', 'ACCEPT', 'FAIL'))",
    ):
        db.execute(text(sql))
    codes = {s.code: s for s in db.scalars(select(Status))}
    for active_code, order in (("OPEN", 1), ("READY_FOR_RETEST", 2), ("ACCEPTED", 3), ("CLOSED", 4)):
        if s := codes.get(active_code):
            s.is_active = True
            s.is_system = True
            s.sort_order = order
    for frm, to, roles, needs_comment in TRANSITIONS:
        if frm in codes and to in codes:
            _get_or_create(db, WorkflowTransition, {"from_status_id": codes[frm].id, "to_status_id": codes[to].id},
                           {"allowed_roles": roles, "requires_comment": needs_comment})


def m015_team_admin_only(db: Session) -> None:
    """Restrict team.view (Team Members page) to the Admin role only."""
    for r in db.scalars(select(Role)).unique():
        perms = list(r.permissions or [])
        if r.code == "ADMIN":
            if "team.view" not in perms:
                r.permissions = [*perms, "team.view"]
        elif "team.view" in perms:
            r.permissions = [p for p in perms if p != "team.view"]


def m016_hidden_admin_access(db: Session) -> None:
    """Grant full Admin page/API access to Akilesh, Varsha and Sivasri while keeping their Tester display role."""
    db.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS has_admin_access BOOLEAN NOT NULL DEFAULT false"))
    emails = [
        "akilesh.thankathurai@iitmpravartak.net",
        "varsha_eswaran@iitmpravartak.net",
        "sivasrigananapathi.sundaram@iitmpravartak.net",
    ]
    db.execute(update(User).where(User.email.in_(emails)).values(has_admin_access=True))


def m017_free_deleted_defect_codes(db: Session) -> None:
    """Archive defect_code on already-deleted defects so their numbers can be reused."""
    for d in db.scalars(select(Defect).where(Defect.is_deleted.is_(True))).unique():
        if "#DEL" not in d.defect_code:
            d.defect_code = f"{d.defect_code}#DEL{d.id}"[:30]


def m018_renumber_defects_sequentially(db: Session) -> None:
    """Ensure all active defects per project are numbered sequentially 1..N without gaps."""
    from app.services.defect_service import _resequence_project_defects
    for p in db.scalars(select(Project).where(Project.is_deleted.is_(False))).unique():
        _resequence_project_defects(db, p.id)


def m019_enable_reopened_status(db: Session) -> None:
    """Enable Reopened status and its workflow transitions for tester reopens."""
    codes = {s.code: s for s in db.scalars(select(Status))}
    reopened = codes.get("REOPENED")
    if reopened is None:
        reopened = Status(code="REOPENED", name="Reopened", color="#B5527A", sort_order=2, is_closed=False, is_system=True, is_active=True)
        db.add(reopened)
        db.flush()
        codes["REOPENED"] = reopened
    else:
        reopened.is_active = True
        reopened.is_system = True
        reopened.sort_order = 2
    for frm, to, roles, needs_comment in [
        ("READY_FOR_RETEST", "REOPENED", ["TESTER", *LEADS], True),
        ("REOPENED", "READY_FOR_RETEST", ["DEVELOPER", *LEADS], True),
        ("REOPENED", "DEFERRED", LEADS, True),
    ]:
        if frm in codes and to in codes:
            _get_or_create(
                db,
                WorkflowTransition,
                {"from_status_id": codes[frm].id, "to_status_id": codes[to].id},
                {"allowed_roles": roles, "requires_comment": needs_comment},
            )


MIGRATIONS = [
    m001_columns, m002_admin, m003_team_testers, m004_accepted_status, m005_notification_events,
    m006_shared_developer, m007_direct_close_workflow, m008_iitm_testers, m009_developer_send_to_retest,
    m010_project_developers, m011_cleanup_team_and_add_akilesh, m012_clean_active_statuses,
    m013_prune_unassigned_notifications, m014_tester_three_buttons, m015_team_admin_only,
    m016_hidden_admin_access, m017_free_deleted_defect_codes, m018_renumber_defects_sequentially,
    m019_enable_reopened_status,
]


def run_migrations(db: Session) -> None:
    row = _get_or_create(db, ApplicationSetting, {"key": "schema_migrations"},
                         {"value": [], "description": "Upgrades already applied to this database."})
    done = list(row.value or [])
    for m in MIGRATIONS:
        if m.__name__ not in done:
            m(db)
            db.flush()
            done.append(m.__name__)
            print(f"Applied upgrade: {m.__doc__.strip().splitlines()[0] if m.__doc__ else m.__name__}")
    row.value = done


def seed_demo(db: Session) -> None:
    from app.services.project_service import ensure_project_developer

    testers = list(db.scalars(select(User).where(User.email.in_([email for _, email in IITM_TESTERS]))))
    devs = []
    for name, code, desc, modules in [
        ("Customer Account Gateway", "CAG", "Self-service portal for account management.", ["Login", "Profile", "Billing", "Notifications"]),
        ("Goods Receipt Manager", "GRM", "Warehouse goods receipt and inspection workflow.", ["Receiving", "Inspection", "Inventory Sync", "Reports"]),
    ]:
        p = _get_or_create(db, Project, {"code": code}, {"name": name, "description": desc})
        for m in modules:
            _get_or_create(db, ProjectModule, {"project_id": p.id, "name": m}, {})
        for u in testers:
            _get_or_create(db, ProjectMember, {"project_id": p.id, "user_id": u.id, "member_role": "TESTER"}, {})
        devs.append(ensure_project_developer(db, p).email)
    print(f"Demo projects (CAG, GRM) and project developers ({', '.join(devs)}; password Developer@123) ready.")


def init_db_core(demo: bool = False) -> None:
    """Create tables, seed reference data and run migrations. Safe to call repeatedly."""
    Base.metadata.create_all(bind=engine)
    with SessionLocal() as db, db.begin():
        db.execute(text("ALTER TABLE users ADD COLUMN IF NOT EXISTS has_admin_access BOOLEAN NOT NULL DEFAULT false"))
        db.execute(text("ALTER TABLE defects ADD COLUMN IF NOT EXISTS severity VARCHAR(32) DEFAULT 'Medium'"))
        db.execute(text("ALTER TABLE defects ADD COLUMN IF NOT EXISTS release VARCHAR(64)"))
        db.execute(text("ALTER TABLE defects ADD COLUMN IF NOT EXISTS testing_phase VARCHAR(64)"))
        db.execute(text("ALTER TABLE defects ADD COLUMN IF NOT EXISTS rca VARCHAR(64)"))
        db.execute(text("ALTER TABLE defects ADD COLUMN IF NOT EXISTS source VARCHAR(20) NOT NULL DEFAULT 'QA'"))
        db.execute(text("ALTER TABLE defect_comments ADD COLUMN IF NOT EXISTS parent_id INTEGER REFERENCES defect_comments(id) ON DELETE SET NULL"))
        db.execute(text("ALTER TABLE defect_attachments ADD COLUMN IF NOT EXISTS comment_id INTEGER REFERENCES defect_comments(id) ON DELETE CASCADE"))
        db.execute(text("ALTER TABLE defect_attachments ADD COLUMN IF NOT EXISTS file_data BYTEA"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS is_deleted BOOLEAN NOT NULL DEFAULT false"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS deleted_at TIMESTAMPTZ"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS deleted_by_id INTEGER REFERENCES users(id) ON DELETE SET NULL"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS exec_count INTEGER NOT NULL DEFAULT 0"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS pass_count INTEGER NOT NULL DEFAULT 0"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS fail_count INTEGER NOT NULL DEFAULT 0"))
        db.execute(text("ALTER TABLE test_case_rows ADD COLUMN IF NOT EXISTS first_execution_status VARCHAR(32)"))
        seed_reference(db)
        seed_lead(db)
        run_migrations(db)
        if demo:
            seed_demo(db)
    print("Database ready.")


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true", help="add sample projects and demo developers")
    args = parser.parse_args()

    init_db_core(demo=args.demo)


if __name__ == "__main__":
    main()
