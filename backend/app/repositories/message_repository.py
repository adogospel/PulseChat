from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import Message
from app.schemas.message import SendMessage


async def store_message(db: AsyncSession, sender_id: UUID, data: SendMessage):
    reply_id = int(data.reply_to_id) if data.reply_to_id is not None else None
    created = await db.scalar(
        insert(Message)
        .values(
            sender_id=sender_id,
            reply_to_id=reply_id,
            **data.model_dump(exclude={"reply_to_id"}),
        )
        .on_conflict_do_nothing(constraint="uq_messages_sender_client")
        .returning(Message)
    )
    if created is not None:
        return created, True
    previous = await db.scalar(
        select(Message).where(
            Message.sender_id == sender_id,
            Message.client_message_id == data.client_message_id,
        )
    )
    if previous is None:
        raise RuntimeError("Conflicting message is unavailable")
    return previous, False


async def message_page(
    db: AsyncSession,
    conversation_id: UUID,
    *,
    before: int | None,
    after: int | None,
    limit: int,
    hidden_through: int = 0,
) -> list[tuple[Message, Message | None]]:
    quoted = aliased(Message)
    query = (
        select(Message, quoted)
        .outerjoin(
            quoted,
            (quoted.id == Message.reply_to_id)
            & (quoted.conversation_id == Message.conversation_id),
            # Quoted content follows the same viewer boundary as history.
        )
        .where(Message.conversation_id == conversation_id, Message.id > hidden_through)
    )
    if before is not None:
        query = query.where(Message.id < before)
    if after is not None:
        query = query.where(Message.id > after)
    order = Message.id.asc() if after is not None else Message.id.desc()
    return [
        (item, reply if reply and reply.id > hidden_through else None)
        for item, reply in await db.execute(query.order_by(order).limit(limit))
    ]
