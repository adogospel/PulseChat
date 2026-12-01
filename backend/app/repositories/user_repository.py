from uuid import UUID

from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User


async def find_by_identifier(db: AsyncSession, identifier: str) -> User | None:
    column = User.email if "@" in identifier else User.username
    return await db.scalar(select(User).where(column == identifier))


async def find_user(
    db: AsyncSession, user_id: UUID, *, lock: bool = False
) -> User | None:
    query = select(User).where(User.id == user_id)
    if lock:
        query = query.with_for_update()
    return await db.scalar(query)
