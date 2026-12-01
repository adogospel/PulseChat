from uuid import UUID

from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.repositories.user_repository import search_users
from app.schemas.conversation import DirectoryUser
from app.schemas.user import ProfileUpdate


async def update_profile(db: AsyncSession, user: User, changes: ProfileUpdate) -> User:
    for name, value in changes.model_dump(exclude_unset=True).items():
        setattr(user, name, value)
    await db.commit()
    await db.refresh(user)
    return user


async def search_directory(db: AsyncSession, user_id: UUID, query: str, limit: int):
    return [
        DirectoryUser.model_validate(row)
        for row in await search_users(db, user_id, query, limit)
    ]
