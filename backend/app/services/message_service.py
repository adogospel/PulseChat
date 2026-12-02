from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    IdempotencyConflict,
    InvalidReadCursor,
    InvalidReplyTarget,
)
from app.models import Message, User
from app.repositories.message_repository import message_page, store_message
from app.schemas.message import (
    MessagePage,
    MessageQuote,
    MessageView,
    ReadMessage,
    SendMessage,
)
from app.services.abuse import guard_message
from app.services.conversation_service import require_contact, require_membership


async def send_message(
    db: AsyncSession, user_id: UUID, data: SendMessage, *, enforce_abuse: bool = False
):
    await require_contact(db, data.conversation_id, user_id)
    await require_membership(db, data.conversation_id, user_id, lock=True)
    if enforce_abuse:
        known = await db.scalar(
            select(Message.id).where(
                Message.sender_id == user_id,
                Message.client_message_id == data.client_message_id,
            )
        )
        if known is None:
            user = await db.get(User, user_id)
            if user is not None:
                guard_message(user, data.conversation_id, data.content)
    reply = None
    if data.reply_to_id is not None:
        reply = await db.get(Message, int(data.reply_to_id))
        if reply is None or reply.conversation_id != data.conversation_id:
            raise InvalidReplyTarget
    message, created = await store_message(db, user_id, data)
    if (
        message.conversation_id != data.conversation_id
        or message.content != data.content
        or message.reply_to_id != (reply.id if reply else None)
    ):
        raise IdempotencyConflict
    return message_view(message, reply), created


def message_view(message: Message, reply: Message | None) -> MessageView:
    return MessageView.model_validate(message).model_copy(
        update={"reply": MessageQuote.from_message(reply) if reply else None}
    )


async def mark_read(
    db: AsyncSession, user_id: UUID, data: ReadMessage
) -> tuple[str, bool]:
    await require_contact(db, data.conversation_id, user_id)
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
    items = [message_view(message, reply) for message, reply in rows[:limit]]
    return MessagePage(
        items=items,
        next_cursor=items[-1].id if len(rows) > limit else None,
    )
