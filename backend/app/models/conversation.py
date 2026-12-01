from datetime import datetime
from uuid import UUID, uuid4

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, UniqueConstraint, func
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Conversation(Base):
    __tablename__ = "conversations"
    __table_args__ = (
        CheckConstraint(
            "user_low_id < user_high_id", name="ck_conversations_ordered_pair"
        ),
        UniqueConstraint("user_low_id", "user_high_id", name="uq_conversations_pair"),
    )

    id: Mapped[UUID] = mapped_column(primary_key=True, default=uuid4)
    user_low_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    user_high_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
