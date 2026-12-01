from datetime import datetime
from uuid import UUID

from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RefreshToken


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
