from typing import Any

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import ApplicationSetting

# Fallbacks used only if a setting row is missing; the real values live in application_settings.
DEFAULTS: dict[str, Any] = {
    "defect_id_format": {"separator": "-", "infix": "DEF", "padding": 3},
    "reminders": {"enabled": True, "frequency_hours": 24, "pending_retest_days": 2},
    "notifications": {"email_enabled": False, "events": {}},
    "attachments": {"max_size_mb": 10, "allowed_types": ["image/png", "image/jpeg", "image/gif", "image/webp"]},
    "environments": ["Development", "QA", "Staging", "UAT", "Production"],
    "assignment_rules": {"testers_can_assign_developer": True},
    "ai_features": {"enabled": False},
}


def get_setting(db: Session, key: str) -> Any:
    row = db.scalar(select(ApplicationSetting).where(ApplicationSetting.key == key))
    if row is None:
        return DEFAULTS.get(key)
    default = DEFAULTS.get(key)
    if isinstance(default, dict) and isinstance(row.value, dict):
        return {**default, **row.value}
    return row.value


def set_setting(db: Session, key: str, value: Any, user_id: int | None) -> ApplicationSetting:
    row = db.scalar(select(ApplicationSetting).where(ApplicationSetting.key == key))
    if row is None:
        row = ApplicationSetting(key=key, value=value, updated_by_id=user_id)
        db.add(row)
    else:
        row.value = value
        row.updated_by_id = user_id
    return row


def event_enabled(db: Session, event: str) -> bool:
    return bool(get_setting(db, "notifications").get("events", {}).get(event, True))
