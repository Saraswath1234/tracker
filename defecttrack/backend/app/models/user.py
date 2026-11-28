from datetime import datetime

from sqlalchemy import Boolean, DateTime, ForeignKey, String, Text
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.database.session import Base
from app.models.mixins import TimestampMixin


class Role(TimestampMixin, Base):
    __tablename__ = "roles"

    id: Mapped[int] = mapped_column(primary_key=True)
    code: Mapped[str] = mapped_column(String(40), unique=True, nullable=False)  # TEST_LEAD, TESTER, DEVELOPER
    name: Mapped[str] = mapped_column(String(80), unique=True, nullable=False)
    description: Mapped[str | None] = mapped_column(Text)
    # Permission keys, e.g. ["projects.manage", "defects.create"]. Checked by middleware, not hardcoded per route.
    permissions: Mapped[list[str]] = mapped_column(JSONB, default=list, nullable=False)

    users: Mapped[list["User"]] = relationship(back_populates="role")


class User(TimestampMixin, Base):
    __tablename__ = "users"

    id: Mapped[int] = mapped_column(primary_key=True)
    full_name: Mapped[str] = mapped_column(String(120), nullable=False)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True, nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    role_id: Mapped[int] = mapped_column(ForeignKey("roles.id", ondelete="RESTRICT"), index=True, nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, default=True, nullable=False)
    has_admin_access: Mapped[bool] = mapped_column(Boolean, default=False, nullable=False)
    last_login_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))

    role: Mapped[Role] = relationship(back_populates="users", lazy="joined")

    @property
    def is_admin(self) -> bool:
        return bool(self.has_admin_access) or (self.role is not None and self.role.code == "ADMIN")

    @property
    def permissions(self) -> list[str]:
        base = list(self.role.permissions or []) if self.role else []
        if self.has_admin_access:
            from app.utilities.permissions import DEFAULT_ROLE_PERMISSIONS
            for p in DEFAULT_ROLE_PERMISSIONS["ADMIN"]:
                if p not in base:
                    base.append(p)
        return base

    def has_permission(self, permission: str) -> bool:
        return permission in self.permissions
