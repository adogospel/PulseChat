from collections.abc import Callable
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import (
    ContactRestricted,
    ConversationReadOnly,
    ConversationUnavailable,
    InvalidPeer,
)
from app.repositories.conversation_repository import (
    conversation_rows,
    database_time,
    find_conversation_peer,
    find_direct,
    find_member,
    lock_conversation,
)
from app.repositories.safety_repository import is_blocked, lock_pair
from app.repositories.user_repository import find_user
from app.schemas.conversation import (
    ConversationPage,
    ConversationPeer,
    ConversationView,
)
from app.schemas.message import MessageView


async def require_membership(
    db: AsyncSession, conversation_id: UUID, user_id: UUID, *, lock: bool = False
):
    member = await find_member(db, conversation_id, user_id)
    if member is None:
        raise ConversationUnavailable
    if lock:
        await lock_conversation(db, conversation_id)
        # The cursor could have advanced while this transaction waited for the lock.
        await db.refresh(member)
    return member


async def conversation_peer(db: AsyncSession, conversation_id: UUID, user_id: UUID):
    peer = await find_conversation_peer(db, conversation_id, user_id)
    if peer is None:
        raise ConversationUnavailable
    return peer


def make_view(row, online: Callable[[UUID], bool]) -> ConversationView:
    (
        conversation,
        member,
        peer_member,
        peer,
        last_message,
        unread,
        blocked,
        now,
        muted,
    ) = row
    state = conversation.effective_state(now)
    visible = state != "expired"
    return ConversationView(
        id=conversation.id,
        created_at=conversation.created_at,
        peer=ConversationPeer(
            id=peer.id,
            username=peer.username,
            display_name=peer.display_name,
            avatar_url=peer.avatar_url,
            online=visible
            and not blocked
            and peer.can_access
            and peer.share_online
            and online(peer.id),
            last_seen_at=peer.last_seen_at
            if visible and not blocked and peer.share_last_seen
            else None,
        ),
        can_message=not blocked and state == "active",
        state=state,
        retention_mode=conversation.retention_mode,
        expires_at=conversation.expires_at,
        closed_at=conversation.closed_at
        or (conversation.expires_at if state != "active" else None),
        server_time=now,
        archived=member.archived_at is not None,
        hidden_through=str(member.hidden_through)
        if visible and member.hidden_through
        else None,
        requests_muted=muted,
        last_message=MessageView.model_validate(last_message)
        if visible and last_message
        else None,
        unread_count=unread if visible else 0,
        last_read_message_id=str(member.last_read_message_id)
        if visible
        and member.last_read_message_id
        and member.last_read_message_id > (member.hidden_through or 0)
        else None,
        peer_last_read_message_id=(
            str(peer_member.last_read_message_id)
            if visible
            and peer_member.last_read_message_id
            and peer_member.last_read_message_id > (member.hidden_through or 0)
            else None
        ),
    )


async def list_conversations(
    db: AsyncSession,
    user_id: UUID,
    online: Callable[[UUID], bool],
    *,
    after: UUID | None,
    limit: int,
    archived: bool = False,
) -> ConversationPage:
    rows = await conversation_rows(
        db, user_id, after=after, limit=limit + 1, archived=archived
    )
    items = [make_view(row, online) for row in rows[:limit]]
    return ConversationPage(
        items=items, next_cursor=items[-1].id if len(rows) > limit else None
    )


async def get_conversation(
    db: AsyncSession,
    user_id: UUID,
    conversation_id: UUID,
    online: Callable[[UUID], bool],
) -> ConversationView:
    rows = await conversation_rows(
        db, user_id, conversation_id=conversation_id, limit=1
    )
    if not rows:
        raise ConversationUnavailable
    return make_view(rows[0], online)


async def open_conversation(
    db: AsyncSession,
    user_id: UUID,
    peer_id: UUID,
    online: Callable[[UUID], bool],
):
    if user_id == peer_id:
        raise InvalidPeer
    conversation_id = await find_direct(db, user_id, peer_id)
    if conversation_id is None:
        raise ContactRestricted
    peer = await find_user(db, peer_id)
    if peer is None:
        raise InvalidPeer
    return await get_conversation(db, user_id, conversation_id, online)


async def require_contact(
    db: AsyncSession, conversation_id: UUID, user_id: UUID
) -> UUID:
    peer = await conversation_peer(db, conversation_id, user_id)
    await lock_pair(db, peer, user_id)
    if await is_blocked(db, peer, user_id):
        raise ContactRestricted
    row = await lock_conversation(db, conversation_id)
    if row is None or row.effective_state(await database_time(db)) != "active":
        raise ConversationReadOnly
    return peer
