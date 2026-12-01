from typing import Annotated

from fastapi import APIRouter, HTTPException, Query
from pydantic import AfterValidator

from app.dependencies.auth import CurrentUser
from app.dependencies.database import Database
from app.schemas.conversation import DirectoryUser
from app.schemas.user import ProfileUpdate, PublicUser, database_text
from app.services.user_service import search_directory, update_profile

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/search", response_model=list[DirectoryUser])
async def search(
    user: CurrentUser,
    db: Database,
    q: Annotated[
        str, Query(min_length=2, max_length=80), AfterValidator(database_text)
    ],
    limit: Annotated[int, Query(ge=1, le=30)] = 15,
):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(422, "Enter at least two search characters")
    return await search_directory(db, user.id, query, limit)


@router.patch("/me", response_model=PublicUser)
async def patch_me(changes: ProfileUpdate, user: CurrentUser, db: Database):
    return await update_profile(db, user, changes)
