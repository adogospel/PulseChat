from uuid import UUID

from sqlalchemy import select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import Message
from app.schemas.message import SendMessage


async def store_message(db: AsyncSession, sender_id: UUID, data: SendMessage):
    created = await db.scalar(
        insert(Message)
        .values(sender_id=sender_id, **data.model_dump())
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
    assert previous is not None
    return previous, False


async def message_page(
    db: AsyncSession,
    conversation_id: UUID,
    *,
    before: int | None,
    after: int | None,
    limit: int,
) -> list[Message]:
    query = select(Message).where(Message.conversation_id == conversation_id)
    if before is not None:
        query = query.where(Message.id < before)
    if after is not None:
        query = query.where(Message.id > after)
    order = Message.id.asc() if after is not None else Message.id.desc()
    return list(await db.scalars(query.order_by(order).limit(limit)))
