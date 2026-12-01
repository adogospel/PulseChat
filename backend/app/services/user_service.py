from sqlalchemy.ext.asyncio import AsyncSession

from app.models import User
from app.schemas.user import ProfileUpdate


async def update_profile(db: AsyncSession, user: User, changes: ProfileUpdate) -> User:
    for name, value in changes.model_dump(exclude_unset=True).items():
        setattr(user, name, value)
    await db.commit()
    await db.refresh(user)
    return user
