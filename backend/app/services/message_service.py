from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import IdempotencyConflict, InvalidReadCursor
from app.models import Message
from app.repositories.message_repository import message_page, store_message
from app.schemas.message import MessagePage, MessageView, ReadMessage, SendMessage
from app.services.conversation_service import require_membership


async def send_message(db: AsyncSession, user_id: UUID, data: SendMessage):
    await require_membership(db, data.conversation_id, user_id, lock=True)
    message, created = await store_message(db, user_id, data)
    if (
        message.conversation_id != data.conversation_id
        or message.content != data.content
    ):
        raise IdempotencyConflict
    return MessageView.model_validate(message), created


async def mark_read(
    db: AsyncSession, user_id: UUID, data: ReadMessage
) -> tuple[str, bool]:
    member = await require_membership(db, data.conversation_id, user_id, lock=True)
    target = await db.get(Message, int(data.message_id))
    if target is None or target.conversation_id != data.conversation_id:
        raise InvalidReadCursor
    if target.id <= (member.last_read_message_id or 0):
        return str(member.last_read_message_id), False
    member.last_read_message_id = target.id
    await db.flush()
    return str(target.id), True


async def history(
    db: AsyncSession,
    user_id: UUID,
    conversation_id: UUID,
    before: str | None,
    after: str | None,
    limit: int,
) -> MessagePage:
    await require_membership(db, conversation_id, user_id)
    rows = await message_page(
        db,
        conversation_id,
        before=int(before) if before is not None else None,
        after=int(after) if after is not None else None,
        limit=limit + 1,
    )
    items = [MessageView.model_validate(row) for row in rows[:limit]]
    return MessagePage(
        items=items,
        next_cursor=items[-1].id if len(rows) > limit else None,
    )
