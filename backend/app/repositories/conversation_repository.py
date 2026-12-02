from uuid import UUID

from sqlalchemy import case, func, or_, select, text, true, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.orm import aliased

from app.models import Conversation, ConversationMember, Message, RequestMute, User
from app.repositories.safety_repository import blocked_between


async def database_time(db: AsyncSession):
    return (await db.execute(select(func.clock_timestamp()))).scalar_one()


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
        select(Conversation)
        .where(Conversation.id == conversation_id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )


async def create_direct(
    db: AsyncSession, user_id: UUID, peer_id: UUID, *, mode="permanent", deadline=None
) -> tuple[UUID, bool]:
    low, high = sorted((user_id, peer_id))
    await db.execute(
        update(Conversation)
        .where(
            Conversation.user_low_id == low,
            Conversation.user_high_id == high,
            Conversation.state == "active",
            Conversation.expires_at <= func.clock_timestamp(),
        )
        .values(
            state=case(
                (Conversation.retention_mode == "ephemeral", "expired"), else_="closed"
            ),
            closed_at=func.coalesce(Conversation.closed_at, Conversation.expires_at),
        )
    )
    created = await db.scalar(
        insert(Conversation)
        .values(
            user_low_id=low, user_high_id=high, retention_mode=mode, expires_at=deadline
        )
        .on_conflict_do_nothing(
            index_elements=["user_low_id", "user_high_id"],
            index_where=text("state = 'active'"),
        )
        .returning(Conversation.id)
    )
    if created is not None:
        db.add_all(
            ConversationMember(conversation_id=created, user_id=member)
            for member in (low, high)
        )
        await db.flush()
        return created, True

    existing = await find_direct(db, user_id, peer_id)
    if existing is None:
        raise RuntimeError("Conflicting direct conversation is unavailable")
    return existing, False


async def find_direct(
    db: AsyncSession, user_id: UUID, peer_id: UUID, *, active_only: bool = True
) -> UUID | None:
    low, high = sorted((user_id, peer_id))
    statement = select(Conversation.id).where(
        Conversation.user_low_id == low, Conversation.user_high_id == high
    )
    if active_only:
        statement = statement.where(
            Conversation.state == "active",
            or_(
                Conversation.expires_at.is_(None),
                Conversation.expires_at > func.clock_timestamp(),
            ),
        )
    return await db.scalar(statement.order_by(Conversation.created_at.desc()).limit(1))


async def conversation_rows(
    db: AsyncSession,
    user_id: UUID,
    *,
    conversation_id: UUID | None = None,
    after: UUID | None = None,
    limit: int = 51,
    archived: bool = False,
):
    peer_member = aliased(ConversationMember)
    latest = aliased(
        Message,
        select(Message)
        .where(
            Message.conversation_id == Conversation.id,
            Message.id > func.coalesce(ConversationMember.hidden_through, 0),
        )
        .correlate(Conversation, ConversationMember)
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
            Message.id > func.coalesce(ConversationMember.hidden_through, 0),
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
            func.clock_timestamp(),
            select(RequestMute.owner_id)
            .where(RequestMute.owner_id == user_id, RequestMute.peer_id == User.id)
            .correlate(User)
            .exists(),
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
    elif archived:
        query = query.where(ConversationMember.archived_at.is_not(None))
    else:
        query = query.where(ConversationMember.archived_at.is_(None))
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
        .join(Conversation, Conversation.id == ConversationMember.conversation_id)
        .where(mine.user_id == user_id, ConversationMember.user_id != user_id)
        .where(
            or_(
                Conversation.retention_mode != "ephemeral",
                Conversation.expires_at > func.clock_timestamp(),
            )
        )
        .distinct()
    )
    if unblocked:
        query = query.where(~blocked_between(user_id, ConversationMember.user_id))
    return list(await db.scalars(query))
