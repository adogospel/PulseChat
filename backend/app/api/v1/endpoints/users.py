from fastapi import APIRouter

from app.dependencies.auth import CurrentUser
from app.dependencies.database import Database
from app.schemas.user import ProfileUpdate, PublicUser
from app.services.user_service import update_profile

router = APIRouter(prefix="/users", tags=["users"])


@router.patch("/me", response_model=PublicUser)
async def patch_me(changes: ProfileUpdate, user: CurrentUser, db: Database):
    return await update_profile(db, user, changes)
