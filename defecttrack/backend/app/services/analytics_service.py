"""Dashboard and report aggregates. Every number is computed from defect rows at request time."""

from collections import defaultdict
from datetime import datetime, timezone

from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Defect, Priority, Project, RetestRecord, Status, User
from app.services.defect_service import filtered_query, pending_retest, to_list_item

AGING_BUCKETS = [("0–2 days", 0, 2), ("3–7 days", 3, 7), ("8–14 days", 8, 14), ("15–30 days", 15, 30), ("Over 30 days", 31, None)]


def _defects(db: Session, user: User, filters: dict) -> list[Defect]:
    return list(db.scalars(filtered_query(db, user, filters)).unique())


def dashboard(db: Session, user: User, project_id: int | None) -> dict:
    defects = _defects(db, user, {"project_id": project_id})
    statuses = list(db.scalars(select(Status).where(Status.is_active).order_by(Status.sort_order)))
    priorities = list(db.scalars(select(Priority).where(Priority.is_active).order_by(Priority.sort_order)))

    by_status, by_priority, open_by_priority = defaultdict(int), defaultdict(int), defaultdict(int)
    by_project = {}
    for d in defects:
        by_status[d.status_id] += 1
        by_priority[d.priority_id] += 1
        if d.status.code == "OPEN":
            open_by_priority[d.priority_id] += 1
        p = by_project.setdefault(d.project_id, {"code": d.project.code, "name": d.project.name, "count": 0})
        p["count"] += 1

    code_count = {s.code: by_status[s.id] for s in statuses}
    return {
        "summary": {
            "total": len(defects),
            "open": code_count.get("OPEN", 0),
            "in_progress": code_count.get("IN_PROGRESS", 0),
            "ready_for_retest": code_count.get("READY_FOR_RETEST", 0),
            "reopened": code_count.get("REOPENED", 0),
            "closed": code_count.get("CLOSED", 0),
        },
        "priorities": [
            {"name": p.name, "color": p.color, "count": by_priority[p.id], "open_count": open_by_priority[p.id]}
            for p in priorities
        ],
        "statuses": [{"name": s.name, "code": s.code, "color": s.color, "is_closed": s.is_closed, "count": by_status[s.id]} for s in statuses],
        "overall": {"total": len(defects), "closed": sum(by_status[s.id] for s in statuses if s.is_closed),
                    "active": sum(by_status[s.id] for s in statuses if not s.is_closed)},
        "projects": sorted(by_project.values(), key=lambda x: -x["count"]),
        "generated_at": datetime.now(timezone.utc).isoformat(),
    }


def report(db: Session, user: User, filters: dict) -> dict:
    defects = _defects(db, user, filters)
    ids = [d.id for d in defects]
    statuses = list(db.scalars(select(Status).order_by(Status.sort_order)))
    priorities = list(db.scalars(select(Priority).order_by(Priority.sort_order)))

    fails = defaultdict(int)
    retests_by_tester = defaultdict(lambda: {"PASS": 0, "ACCEPT": 0, "FAIL": 0})
    if ids:
        for r in db.scalars(select(RetestRecord).where(RetestRecord.defect_id.in_(ids))).unique():
            retests_by_tester[r.tester_id][r.result] += 1
            if r.result == "FAIL":
                fails[r.defect_id] += 1

    now = datetime.now(timezone.utc)
    open_defects = [d for d in defects if not d.status.is_closed]
    closed = [d for d in defects if d.status.is_closed]
    resolution = [(d.closed_at - d.created_at).total_seconds() / 86400 for d in closed if d.closed_at]

    def split(key_fn, name_fn, extra=None):  # noqa: C901
        out = {}
        for d in defects:
            k = key_fn(d)
            row = out.setdefault(k, {"name": name_fn(d), "total": 0, "open": 0, "closed": 0, **(extra() if extra else {})})
            row["total"] += 1
            row["closed" if d.status.is_closed else "open"] += 1
            if "ready_for_retest" in row and d.status.code == "READY_FOR_RETEST":
                row["ready_for_retest"] += 1
            if "times_reopened" in row:
                row["times_reopened"] += fails[d.id]
        return sorted(out.values(), key=lambda r: -r["total"])

    by_priority = []
    for p in priorities:
        ds = [d for d in defects if d.priority_id == p.id]
        by_priority.append({"name": p.name, "color": p.color, "sla_days": p.sla_days, "total": len(ds),
                            "open": sum(not d.status.is_closed for d in ds), "closed": sum(d.status.is_closed for d in ds)})

    # Tester-wise rows are keyed by name, so typed tester names and sign-in accounts line up.
    testers = {}
    def trow(name):
        return testers.setdefault(name.strip().lower(), {"name": name.strip(), "logged": 0, "assigned": 0, "retests_passed": 0, "retests_failed": 0})
    for d in defects:
        if d.created_by.role.code != "DEVELOPER":
            trow(d.created_by.full_name)["logged"] += 1
        if d.tester_name:
            trow(d.tester_name)["assigned"] += 1
    for uid, counts in retests_by_tester.items():
        row = trow(db.get(User, uid).full_name)
        row["retests_passed"] += counts["PASS"]
        row["retests_failed"] += counts["FAIL"]
    tester_rows = sorted(testers.values(), key=lambda r: -(r["logged"] + r["assigned"]))

    aging = []
    for label, lo, hi in AGING_BUCKETS:
        row = {"bucket": label, "total": 0}
        for p in priorities:
            row[p.name] = 0
        for d in open_defects:
            age = (now - d.created_at).days
            if age >= lo and (hi is None or age <= hi):
                row["total"] += 1
                row[d.priority.name] = row.get(d.priority.name, 0) + 1
        aging.append(row)

    oldest = sorted(open_defects, key=lambda d: d.created_at)[:50]

    return {
        "summary": {
            "total": len(defects), "open": len(open_defects), "closed": len(closed),
            "reopened": sum(d.status.code == "REOPENED" for d in defects),
            "ever_reopened": sum(1 for d in defects if fails[d.id]),
            "pending_retest": sum(d.status.code == "READY_FOR_RETEST" for d in defects),
            "sla_breached": sum(1 for d in open_defects if (now - d.created_at).days > d.priority.sla_days),
            "avg_resolution_days": round(sum(resolution) / len(resolution), 1) if resolution else None,
        },
        "by_priority": by_priority,
        "by_status": [{"name": s.name, "color": s.color, "total": sum(d.status_id == s.id for d in defects)} for s in statuses],
        "by_project": split(lambda d: d.project_id, lambda d: d.project.name),
        "by_developer": split(lambda d: (d.developer_name or "").strip().lower(),
                              lambda d: d.developer_name or "Unassigned",
                              lambda: {"ready_for_retest": 0, "times_reopened": 0}),
        "by_tester": tester_rows,
        "aging": aging,
        "oldest_open": [to_list_item(d).model_dump(mode="json") for d in oldest],
        "pending_retest": [i.model_dump(mode="json") for i in pending_retest(db, user, filters.get("project_id"))],
        "priorities": [p.name for p in priorities],
    }
