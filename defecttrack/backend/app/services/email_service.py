import logging
import smtplib
import threading
from email.message import EmailMessage

from app.config import get_settings

log = logging.getLogger("defecttrack.email")


def smtp_configured() -> bool:
    return bool(get_settings().smtp_host)


def send_email(to: str, subject: str, body: str) -> bool:
    s = get_settings()
    if not s.smtp_host:
        return False
    msg = EmailMessage()
    msg["From"], msg["To"], msg["Subject"] = s.smtp_from, to, subject
    msg.set_content(body)
    try:
        with smtplib.SMTP(s.smtp_host, s.smtp_port, timeout=15) as smtp:
            if s.smtp_use_tls:
                smtp.starttls()
            if s.smtp_user:
                smtp.login(s.smtp_user, s.smtp_password)
            smtp.send_message(msg)
        return True
    except Exception as exc:  # email must never break the request that triggered it
        log.warning("Email to %s failed: %s", to, exc)
        return False


def send_in_background(notification_ids_and_mail: list[tuple[int, str, str, str]]) -> None:
    """Send emails off the request thread, then flag notifications.email_sent."""

    def work():
        from app.database.session import SessionLocal
        from app.models import Notification

        sent = [nid for nid, to, subj, body in notification_ids_and_mail if send_email(to, subj, body)]
        if sent:
            with SessionLocal() as db:
                for n in db.query(Notification).filter(Notification.id.in_(sent)):
                    n.email_sent = True
                db.commit()

    if notification_ids_and_mail:
        threading.Thread(target=work, daemon=True).start()
