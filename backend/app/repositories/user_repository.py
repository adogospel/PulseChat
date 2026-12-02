import re
from uuid import UUID

from sqlalchemy import and_, func, or_, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import RefreshToken, User
from app.repositories.safety_repository import blocked_between


async def find_by_identifier(db: AsyncSession, identifier: str) -> User | None:
    column = User.email if "@" in identifier else User.username
    return await db.scalar(select(User).where(column == identifier))


async def find_user(
    db: AsyncSession, user_id: UUID, *, lock: bool = False
) -> User | None:
    query = select(User).where(User.id == user_id)
    if lock:
        query = query.with_for_update().execution_options(populate_existing=True)
    return await db.scalar(query)


async def search_users(db: AsyncSession, user_id: UUID, query: str, limit: int):
    normalized = query.lower()
    match = (
        User.pulse_id == normalized
        if re.fullmatch(r"pc_[0-9a-f]{24}", normalized)
        else or_(
            User.username == normalized,
            and_(
                User.visibility == "public",
                or_(
                    User.username.startswith(normalized, autoescape=True),
                    User.display_name.icontains(query, autoescape=True),
                ),
            ),
        )
    )
    has_guest_session = (
        select(RefreshToken.id)
        .where(
            RefreshToken.user_id == User.id,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > func.now(),
        )
        .exists()
    )
    statement = (
        select(User.id, User.username, User.display_name, User.avatar_url)
        .where(
            User.is_active.is_(True),
            User.id != user_id,
            User.visibility != "invisible",
            ~blocked_between(user_id, User.id),
            or_(User.email.is_not(None), has_guest_session),
            match,
        )
        .order_by(User.username)
        .limit(limit)
    )
    return (await db.execute(statement)).mappings().all()
