from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.repositories.conversation_repository import find_peers
from app.repositories.user_repository import find_user


async def update_presence(
    db: AsyncSession, user_id: UUID, *, online: bool
) -> tuple[list[UUID], datetime | None, bool]:
    user = await find_user(db, user_id)
    if user is None:
        return [], None, False
    if not online and user.can_access:
        user.last_seen_at = datetime.now(UTC)
    peers = (
        await find_peers(db, user_id, unblocked=True)
        if user.share_online or user.share_last_seen
        else []
    )
    return (
        peers,
        user.last_seen_at if user.share_last_seen and user.is_active else None,
        online and user.can_access and user.share_online,
    )
