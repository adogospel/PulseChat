from uuid import UUID

from sqlalchemy import or_, select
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


async def search_users(db: AsyncSession, user_id: UUID, query: str, limit: int):
    statement = (
        select(User.id, User.username, User.display_name, User.avatar_url)
        .where(
            User.is_active.is_(True),
            User.id != user_id,
            or_(
                User.username.startswith(query.lower(), autoescape=True),
                User.display_name.icontains(query, autoescape=True),
            ),
        )
        .order_by(User.username)
        .limit(limit)
    )
    return (await db.execute(statement)).mappings().all()
