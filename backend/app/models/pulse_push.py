from datetime import date, datetime
from uuid import UUID, uuid4

from sqlalchemy import (
    BigInteger,
    Boolean,
    Date,
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    UniqueConstraint,
    false,
    func,
    text,
    true,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class PushPreference(Base):
    __tablename__ = "push_preferences"

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    messages: Mapped[bool] = mapped_column(Boolean, server_default=true())
    requests: Mapped[bool] = mapped_column(Boolean, server_default=true())
    expiry: Mapped[bool] = mapped_column(Boolean, server_default=true())
    security: Mapped[bool] = mapped_column(Boolean, server_default=true())
    analytics: Mapped[bool] = mapped_column(Boolean, server_default=false())
    analytics_since: Mapped[date | None] = mapped_column(Date)
    first_response_on: Mapped[date | None] = mapped_column(Date)


class PushSubscription(Base):
    __tablename__ = "push_subscriptions"

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), index=True)
    session_id: Mapped[UUID] = mapped_column(unique=True)
    endpoint: Mapped[str] = mapped_column(Text)
    endpoint_digest: Mapped[str] = mapped_column(String(64), unique=True)
    p256dh: Mapped[str] = mapped_column(String(87))
    auth: Mapped[str] = mapped_column(String(22))
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class PushJob(Base):
    __tablename__ = "push_jobs"
    __table_args__ = (
        UniqueConstraint("subscription_id", "event_key", name="uq_push_job_event"),
        Index(
            "ix_push_jobs_ready",
            "available_at",
            postgresql_where=text("finished_at IS NULL"),
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, primary_key=True)
    subscription_id: Mapped[UUID] = mapped_column(
        ForeignKey("push_subscriptions.id", ondelete="CASCADE")
    )
    kind: Mapped[str] = mapped_column(String(12))
    event_key: Mapped[str] = mapped_column(String(120))
    actor_id: Mapped[UUID | None]
    conversation_id: Mapped[UUID | None]
    message_id: Mapped[int | None] = mapped_column(BigInteger)
    request_id: Mapped[UUID | None]
    deadline: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
    available_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    attempts: Mapped[int] = mapped_column(server_default="0")
    finished_at: Mapped[datetime | None] = mapped_column(
        DateTime(timezone=True), index=True
    )


class ProductActivity(Base):
    __tablename__ = "product_activity"
    __table_args__ = (Index("ix_product_activity_day", "day"),)

    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    day: Mapped[date] = mapped_column(Date, primary_key=True)
    kind: Mapped[str] = mapped_column(String(16), primary_key=True)


class PushDailyCount(Base):
    __tablename__ = "push_daily_counts"

    day: Mapped[date] = mapped_column(Date, primary_key=True)
    outcome: Mapped[str] = mapped_column(String(16), primary_key=True)
    total: Mapped[int] = mapped_column(BigInteger)
