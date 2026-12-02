from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    ConversationReadOnly,
    IdempotencyConflict,
    InvalidReadCursor,
    InvalidReplyTarget,
)
from app.models import Conversation, Message, User
from app.repositories.conversation_repository import database_time, lock_conversation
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
from app.services.product_analytics import record_reply
from app.services.pulse_push import enqueue


async def send_message(
    db: AsyncSession, user_id: UUID, data: SendMessage, *, enforce_abuse: bool = False
):
    await require_contact(db, data.conversation_id, user_id)
    member = await require_membership(db, data.conversation_id, user_id, lock=True)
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
        if (
            reply is None
            or reply.conversation_id != data.conversation_id
            or reply.id <= (member.hidden_through or 0)
        ):
            raise InvalidReplyTarget
    message, created = await store_message(db, user_id, data)
    conversation = await db.get(Conversation, data.conversation_id)
    if conversation.effective_state(await database_time(db)) != "active":
        raise ConversationReadOnly
    if (
        message.conversation_id != data.conversation_id
        or message.content != data.content
        or message.reply_to_id != (reply.id if reply else None)
    ):
        raise IdempotencyConflict
    if not created and message.id <= (member.hidden_through or 0):
        raise IdempotencyConflict
    if created:
        peer = (
            conversation.user_high_id
            if conversation.user_low_id == user_id
            else conversation.user_low_id
        )
        await enqueue(
            db,
            peer,
            "message",
            f"message:{message.id}",
            actor_id=user_id,
            conversation_id=conversation.id,
            message_id=message.id,
            deadline=conversation.expires_at,
        )
        await record_reply(db, user_id, peer, conversation.id)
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
    if (
        target is None
        or target.conversation_id != data.conversation_id
        or target.id <= (member.hidden_through or 0)
    ):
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
    member = await require_membership(db, conversation_id, user_id)
    conversation: Conversation = await lock_conversation(db, conversation_id)
    await db.refresh(member)
    if conversation.effective_state(await database_time(db)) == "expired":
        return MessagePage(items=[], next_cursor=None)
    rows = await message_page(
        db,
        conversation_id,
        before=int(before) if before is not None else None,
        after=int(after) if after is not None else None,
        limit=limit + 1,
        hidden_through=member.hidden_through or 0,
    )
    if conversation.effective_state(await database_time(db)) == "expired":
        return MessagePage(items=[], next_cursor=None)
    items = [message_view(message, reply) for message, reply in rows[:limit]]
    return MessagePage(
        items=items,
        next_cursor=items[-1].id if len(rows) > limit else None,
    )
