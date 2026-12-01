from datetime import datetime
from uuid import UUID

from sqlalchemy import (
    BigInteger,
    CheckConstraint,
    DateTime,
    ForeignKeyConstraint,
    Identity,
    String,
    UniqueConstraint,
    func,
)
from sqlalchemy.orm import Mapped, mapped_column

from app.db.base import Base


class Message(Base):
    __tablename__ = "messages"
    __table_args__ = (
        ForeignKeyConstraint(
            ["conversation_id", "sender_id"],
            ["conversation_members.conversation_id", "conversation_members.user_id"],
            name="fk_messages_sender_membership",
            ondelete="CASCADE",
        ),
        UniqueConstraint(
            "sender_id", "client_message_id", name="uq_messages_sender_client"
        ),
        UniqueConstraint("conversation_id", "id", name="uq_messages_conversation_id"),
        ForeignKeyConstraint(
            ["conversation_id", "reply_to_id"],
            ["messages.conversation_id", "messages.id"],
            name="fk_messages_reply_within_conversation",
        ),
        CheckConstraint(
            "char_length(content) BETWEEN 1 AND 4000", name="ck_messages_content"
        ),
    )

    id: Mapped[int] = mapped_column(BigInteger, Identity(always=True), primary_key=True)
    conversation_id: Mapped[UUID]
    sender_id: Mapped[UUID]
    client_message_id: Mapped[UUID]
    content: Mapped[str] = mapped_column(String(4000))
    reply_to_id: Mapped[int | None] = mapped_column(BigInteger)
    created_at: Mapped[datetime] = mapped_column(
        DateTime(timezone=True), server_default=func.clock_timestamp()
    )
