from datetime import datetime
from uuid import UUID

from sqlalchemy import delete, func, select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import PushSubscription, RefreshToken, User


def active_tokens(user_id: UUID):
    return (
        RefreshToken.user_id == user_id,
        RefreshToken.revoked_at.is_(None),
        RefreshToken.expires_at > func.now(),
    )


async def active_session(db: AsyncSession, user_id: UUID, session_id: UUID) -> bool:
    return bool(
        await db.scalar(
            select(RefreshToken.id)
            .join(User, User.id == RefreshToken.user_id)
            .where(
                *active_tokens(user_id),
                RefreshToken.session_id == session_id,
                User.can_access,
            )
            .limit(1)
        )
    )


async def list_sessions(db: AsyncSession, user_id: UUID):
    return await db.scalars(
        select(RefreshToken)
        .where(*active_tokens(user_id))
        .order_by(RefreshToken.created_at.desc())
    )


async def revoke_user_sessions(
    db: AsyncSession,
    user_id: UUID,
    now: datetime,
    *,
    keep: UUID | None = None,
    target: UUID | None = None,
):
    query = update(RefreshToken).where(
        RefreshToken.user_id == user_id, RefreshToken.revoked_at.is_(None)
    )
    if keep is not None:
        query = query.where(RefreshToken.session_id != keep)
    if target is not None:
        query = query.where(RefreshToken.session_id == target)
    sessions = set(
        await db.scalars(
            query.values(revoked_at=now).returning(RefreshToken.session_id)
        )
    )
    if sessions:
        await db.execute(
            delete(PushSubscription).where(
                PushSubscription.user_id == user_id,
                PushSubscription.session_id.in_(sessions),
            )
        )
    return sessions


async def find_token_owner(db: AsyncSession, digest: str) -> UUID | None:
    return await db.scalar(
        select(RefreshToken.user_id).where(RefreshToken.token_hash == digest)
    )


async def find_token(db: AsyncSession, digest: str) -> RefreshToken | None:
    return await db.scalar(
        select(RefreshToken).where(RefreshToken.token_hash == digest)
    )


async def revoke_session(db: AsyncSession, session_id: UUID, now: datetime) -> None:
    await db.execute(
        update(RefreshToken)
        .where(RefreshToken.session_id == session_id, RefreshToken.revoked_at.is_(None))
        .values(revoked_at=now)
    )
    await db.execute(
        delete(PushSubscription).where(PushSubscription.session_id == session_id)
    )
