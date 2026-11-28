"""Rule-based reminders run by APScheduler. Frequency and thresholds come from application_settings."""

import logging
from datetime import datetime, timedelta, timezone

from apscheduler.schedulers.background import BackgroundScheduler
from sqlalchemy import select

from app.database.session import SessionLocal
from app.models import Defect, Notification, Project, ProjectMember, Role, Status, User
from app.services.notification_service import notify
from app.services.settings_service import get_setting, set_setting

log = logging.getLogger("defecttrack.scheduler")
scheduler = BackgroundScheduler(timezone="UTC")
CHECK_EVERY_MINUTES = 15


def _recently_notified(db, user_id: int, defect_id: int, kind: str, since: datetime) -> bool:
    return db.scalar(select(Notification.id).where(
        Notification.user_id == user_id, Notification.defect_id == defect_id, Notification.type == kind,
        Notification.created_at >= since)) is not None


def send_reminders(force: bool = False) -> dict:
    """Notify about defects past their SLA and fixes waiting too long for retest."""
    with SessionLocal() as db:
        cfg = get_setting(db, "reminders")
        state = get_setting(db, "reminders_state") or {}
        now = datetime.now(timezone.utc)
        hours = max(1, int(cfg.get("frequency_hours", 24)))
        last = state.get("last_run")
        if not force:
            if not cfg.get("enabled", True):
                return {"skipped": "disabled"}
            if last and now - datetime.fromisoformat(last) < timedelta(hours=hours):
                return {"skipped": "not due"}

        since = now - timedelta(hours=hours)
        leads = list(db.scalars(select(User).join(Role).where(Role.code.in_(("TEST_LEAD", "ADMIN")), User.is_active)).unique())
        sent = {"sla": 0, "retest": 0}
        open_defects = db.scalars(select(Defect).join(Status, Status.id == Defect.status_id)
                                  .join(Project, Project.id == Defect.project_id)
                                  .where(Defect.is_deleted.is_(False), Project.is_deleted.is_(False), Status.is_closed.is_(False))).unique()
        retest_days = int(cfg.get("pending_retest_days", 2))
        for d in open_defects:
            age = (now - d.created_at).days
            if d.status.code != "READY_FOR_RETEST" and age > d.priority.sla_days:
                if d.assigned_developer and d.assigned_developer.is_active:
                    sla_targets = [d.assigned_developer]
                else:
                    devs = list(db.scalars(
                        select(User).join(ProjectMember, ProjectMember.user_id == User.id)
                        .where(ProjectMember.project_id == d.project_id, ProjectMember.member_role == "DEVELOPER", User.is_active)
                    ).unique())
                    sla_targets = devs or leads
                for u in sla_targets:
                    if not _recently_notified(db, u.id, d.id, "sla_breached", since):
                        sent["sla"] += len(notify(db, [u], "sla_breached", f"{d.defect_code} is past its SLA",
                            f"{d.defect_code} ({d.priority.name}) has been open {age} days; the SLA is {d.priority.sla_days}. {d.summary}", d))
            if d.status.code == "READY_FOR_RETEST" and d.fixed_at and (now - d.fixed_at).days >= retest_days:
                u = d.assigned_tester or d.created_by
                if u and not _recently_notified(db, u.id, d.id, "retest_reminder", since):
                    sent["retest"] += len(notify(db, [u], "retest_reminder", f"{d.defect_code} is waiting for retest",
                        f"{d.defect_code} was marked fixed {(now - d.fixed_at).days} day(s) ago. {d.summary}", d))
        set_setting(db, "reminders_state", {"last_run": now.isoformat(), "last_result": sent}, None)
        db.commit()
        log.info("Reminders sent: %s", sent)
        return sent


def _tick():
    try:
        send_reminders()
    except Exception:
        log.exception("Reminder job failed")


def start_scheduler() -> None:
    if not scheduler.running:
        scheduler.add_job(_tick, "interval", minutes=CHECK_EVERY_MINUTES, id="reminders", replace_existing=True,
                          next_run_time=datetime.now(timezone.utc) + timedelta(seconds=30))
        scheduler.start()


def stop_scheduler() -> None:
    if scheduler.running:
        scheduler.shutdown(wait=False)
