from uuid import UUID

from sqlalchemy import func, select, true
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import Conversation, ConversationMember, Message, User
from app.repositories.safety_repository import blocked_between


async def find_member(
    db: AsyncSession, conversation_id: UUID, user_id: UUID
) -> ConversationMember | None:
    return await db.get(ConversationMember, (conversation_id, user_id))


async def find_conversation_peer(
    db: AsyncSession, conversation_id: UUID, user_id: UUID
) -> UUID | None:
    member = aliased(ConversationMember)
    return await db.scalar(
        select(ConversationMember.user_id)
        .join(member, member.conversation_id == ConversationMember.conversation_id)
        .where(
            member.conversation_id == conversation_id,
            member.user_id == user_id,
            ConversationMember.user_id != user_id,
        )
    )


async def lock_conversation(
    db: AsyncSession, conversation_id: UUID
) -> Conversation | None:
    return await db.scalar(
        select(Conversation).where(Conversation.id == conversation_id).with_for_update()
    )


async def create_direct(
    db: AsyncSession, user_id: UUID, peer_id: UUID
) -> tuple[UUID, bool]:
    low, high = sorted((user_id, peer_id))
    created = await db.scalar(
        insert(Conversation)
        .values(user_low_id=low, user_high_id=high)
        .on_conflict_do_nothing(constraint="uq_conversations_pair")
        .returning(Conversation.id)
    )
    if created is not None:
        db.add_all(
            ConversationMember(conversation_id=created, user_id=member)
            for member in (low, high)
        )
        await db.flush()
        return created, True

    existing = await db.scalar(
        select(Conversation.id).where(
            Conversation.user_low_id == low, Conversation.user_high_id == high
        )
    )
    if existing is None:
        raise RuntimeError("Conflicting direct conversation is unavailable")
    return existing, False


async def find_direct(db: AsyncSession, user_id: UUID, peer_id: UUID) -> UUID | None:
    low, high = sorted((user_id, peer_id))
    return await db.scalar(
        select(Conversation.id).where(
            Conversation.user_low_id == low, Conversation.user_high_id == high
        )
    )


async def conversation_rows(
    db: AsyncSession,
    user_id: UUID,
    *,
    conversation_id: UUID | None = None,
    after: UUID | None = None,
    limit: int = 51,
):
    peer_member = aliased(ConversationMember)
    latest = aliased(
        Message,
        select(Message)
        .where(Message.conversation_id == Conversation.id)
        .correlate(Conversation)
        .order_by(Message.id.desc())
        .limit(1)
        .lateral(),
    )
    unread = (
        select(func.count())
        .select_from(Message)
        .where(
            Message.conversation_id == Conversation.id,
            Message.sender_id != user_id,
            Message.id > func.coalesce(ConversationMember.last_read_message_id, 0),
        )
        .correlate(Conversation, ConversationMember)
        .scalar_subquery()
    )
    query = (
        select(
            Conversation,
            ConversationMember,
            peer_member,
            User,
            latest,
            unread,
            blocked_between(user_id, User.id),
        )
        .select_from(ConversationMember)
        .join(Conversation, Conversation.id == ConversationMember.conversation_id)
        .join(
            peer_member,
            (peer_member.conversation_id == Conversation.id)
            & (peer_member.user_id != user_id),
        )
        .join(User, User.id == peer_member.user_id)
        .outerjoin(latest, true())
        .where(ConversationMember.user_id == user_id)
        .order_by(Conversation.id)
        .limit(limit)
    )
    if conversation_id is not None:
        query = query.where(Conversation.id == conversation_id)
    if after is not None:
        query = query.where(Conversation.id > after)
    return (await db.execute(query)).all()


async def find_peers(
    db: AsyncSession, user_id: UUID, *, unblocked: bool = False
) -> list[UUID]:
    mine = aliased(ConversationMember)
    query = (
        select(ConversationMember.user_id)
        .join(mine, mine.conversation_id == ConversationMember.conversation_id)
        .where(mine.user_id == user_id, ConversationMember.user_id != user_id)
        .distinct()
    )
    if unblocked:
        query = query.where(~blocked_between(user_id, ConversationMember.user_id))
    return list(await db.scalars(query))
