from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, String, func, text
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (
        CheckConstraint(
            "user_low_id < user_high_id", name="ck_conversations_ordered_pair"
        ),
        Index(
            "uq_conversations_active_pair",
            "user_low_id",
            "user_high_id",
            unique=True,
            postgresql_where=text("state = 'active'"),
        ),
        Index(
            "ix_conversations_expiry",
            "expires_at",
            postgresql_where=text("expires_at IS NOT NULL AND purged_at IS NULL"),
        ),
        CheckConstraint(
            "state IN ('active','closed','expired')", name="ck_conversations_state"
        ),
        CheckConstraint(
            "(retention_mode = 'permanent' AND expires_at IS NULL) OR "
            "(retention_mode IN ('closing','ephemeral') AND expires_at IS NOT NULL)",
            name="ck_conversations_retention",
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_low_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    user_high_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    state: Mapped[str] = mapped_column(String(8), server_default="active")
    retention_mode: Mapped[str] = mapped_column(String(9), server_default="permanent")
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    closed_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    purged_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )

    def effective_state(self, now: datetime):
        if self.expires_at is not None and self.expires_at <= now:
            return "expired" if self.retention_mode == "ephemeral" else "closed"
        return self.state
