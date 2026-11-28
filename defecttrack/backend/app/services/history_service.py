from sqlalchemy.orm import Session

from app.models import Defect, DefectHistory, Project, User


def record(
    db: Session, defect: Defect, actor: User | None, action: str,
    field: str | None = None, old=None, new=None, note: str | None = None,
) -> DefectHistory:
    """Append one audit row. Called inside the same transaction as the change it describes."""
    row = DefectHistory(
        defect_id=defect.id,
        actor_id=actor.id if actor else None,
        action=action,
        field_name=field,
        old_value=None if old is None else str(old),
        new_value=None if new is None else str(new),
        note=note,
    )
    db.add(row)
    return row


def record_project(db: Session, project: Project, actor: User | None, action: str, note: str | None = None) -> DefectHistory:
    row = DefectHistory(project_id=project.id, actor_id=actor.id if actor else None, action=action,
                        note=note or f"{project.code} · {project.name}")
    db.add(row)
    return row
