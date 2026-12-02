from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    Boolean,
    CheckConstraint,
    DateTime,
    ForeignKey,
    Index,
    String,
    text,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class RetentionOffer(Base):
    __tablename__ = "retention_offers"

    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("conversations.id"), primary_key=True
    )
    id: Mapped[UUID] = mapped_column(default=uuid4)
    proposer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    terms: Mapped[dict] = mapped_column(JSONB)
    reopen: Mapped[bool] = mapped_column(Boolean)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), index=True)


class RequestMute(Base):
    __tablename__ = "request_mutes"

    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    peer_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)


class PulseLink(Base):
    __tablename__ = "pulse_links"
    __table_args__ = (
        CheckConstraint(
            "(kind = 'invite' AND expires_at IS NOT NULL AND public_code IS NULL) "
            "OR (kind = 'contact' AND expires_at IS NULL AND public_code IS NOT NULL "
            "AND used_at IS NULL)",
            name="ck_pulse_links_kind",
        ),
        Index(
            "uq_pulse_links_active_contact",
            "owner_id",
            unique=True,
            postgresql_where=text("kind = 'contact' AND revoked_at IS NULL"),
        ),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    digest: Mapped[str] = mapped_column(String(64), unique=True)
    terms: Mapped[dict] = mapped_column(JSONB)
    kind: Mapped[str] = mapped_column(String(7), server_default="invite")
    public_code: Mapped[str | None] = mapped_column(String(43))
    created_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    expires_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True
    )
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
