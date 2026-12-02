from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models.safety import Block


def pair_filter(left, right, a, b):
    return or_(and_(left == a, right == b), and_(left == b, right == a))


def blocked_between(a, b):
    return (
        select(Block.blocker_id)
        .where(pair_filter(Block.blocker_id, Block.blocked_id, a, b))
        .exists()
    )


async def lock_pair(db: AsyncSession, first: UUID, second: UUID) -> None:
    low, high = sorted((first, second))
    await db.execute(
        select(
            func.pg_advisory_xact_lock(func.hashtextextended(f"pair:{low}:{high}", 0))
        )
    )


async def is_blocked(db: AsyncSession, first: UUID, second: UUID) -> bool:
    return bool(await db.scalar(select(blocked_between(first, second))))
