from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    DateTime,
    ForeignKey,
    ForeignKeyConstraint,
    Index,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class ConversationMember(Base):
    __tablename__ = "conversation_members"
    __table_args__ = (
        ForeignKeyConstraint(
            ["conversation_id", "last_read_message_id"],
            ["messages.conversation_id", "messages.id"],
            name="fk_conversation_members_read_message",
            use_alter=True,
        ),
        Index(
            "ix_conversation_members_user_conversation", "user_id", "conversation_id"
        ),
    )

    conversation_id: Mapped[UUID] = mapped_column(
        ForeignKey("conversations.id", ondelete="CASCADE"), primary_key=True
    )
    user_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"), primary_key=True)
    last_read_message_id: Mapped[int | None] = mapped_column(BigInteger)
    hidden_through: Mapped[int | None] = mapped_column(BigInteger)
    archived_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    joined_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.now()
    )
