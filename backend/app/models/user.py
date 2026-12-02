import uuid
from datetime import UTC, datetime

from sqlalchemy import Boolean, CheckConstraint, DateTime, String, false, or_, true
from sqlalchemy.ext.hybrid import hybrid_property
from sqlalchemy.orm import Mapped, mapped_column, relationship
from sqlalchemy.sql import func

from app.db.base import Base


class User(Base):
    __tablename__ = "users"
    __table_args__ = (
        CheckConstraint(
            "(email IS NULL) = (password_hash IS NULL)",
            name="ck_users_credentials_pair",
        ),
        CheckConstraint(
            "role = 'user' OR (role IN ('moderator','admin') AND email IS NOT NULL)",
            name="ck_users_role",
        ),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    username: Mapped[str] = mapped_column(String(30), unique=True, index=True)
    pulse_id: Mapped[str] = mapped_column(
        String(27),
        unique=True,
        index=True,
        server_default=func.concat(
            "pc_",
            func.substr(
                func.replace(func.gen_random_uuid().cast(String), "-", ""), 1, 24
            ),
        ),
    )
    recovery_hash: Mapped[str | None] = mapped_column(
        String(64), unique=True, index=True
    )
    email: Mapped[str | None] = mapped_column(String(254), unique=True, index=True)
    visibility: Mapped[str] = mapped_column(String(10), server_default="private")
    allow_requests: Mapped[bool] = mapped_column(Boolean, server_default=true())
    share_online: Mapped[bool] = mapped_column(Boolean, server_default=true())
    share_last_seen: Mapped[bool] = mapped_column(Boolean, server_default=true())
    suspended_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    role: Mapped[str] = mapped_column(String(10), server_default="user")
    moderation_banned: Mapped[bool] = mapped_column(Boolean, server_default=false())
    access_suspended_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )
    contact_restricted_until: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True)
    )
    display_name: Mapped[str] = mapped_column(String(80))
    password_hash: Mapped[str | None] = mapped_column(String(255))
    bio: Mapped[str | None] = mapped_column(String(160))
    avatar_url: Mapped[str | None] = mapped_column(String(2048))
    is_active: Mapped[bool] = mapped_column(Boolean, server_default=true())
    last_seen_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    updated_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now(), onupdate=func.now()
    )
    refresh_tokens: Mapped[list["RefreshToken"]] = relationship(  # noqa: F821
        back_populates="user", passive_deletes=True
    )

    @hybrid_property
    def can_access(self) -> bool:
        return (
            self.is_active
            and not self.moderation_banned
            and (
                self.access_suspended_until is None
                or self.access_suspended_until <= datetime.now(UTC)
            )
        )

    @can_access.inplace.expression
    @classmethod
    def _can_access(cls):
        return (
            cls.is_active
            & ~cls.moderation_banned
            & or_(
                cls.access_suspended_until.is_(None),
                cls.access_suspended_until <= func.now(),
            )
        )
