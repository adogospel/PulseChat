from typing import Annotated

from fastapi import APIRouter, HTTPException, Query, Request
from pydantic import AfterValidator

from app.dependencies.auth import CurrentUser, VerifiedIdentity
from app.dependencies.database import Database
from app.schemas.conversation import DirectoryUser
from app.schemas.user import ProfileUpdate, PublicUser, database_text
from app.services.abuse import budget_search
from app.services.user_service import search_directory, update_profile

router = APIRouter(prefix="/users", tags=["users"])


@router.get("/search", response_model=list[DirectoryUser])
async def search(
    user: CurrentUser,
    identity: VerifiedIdentity,
    request: Request,
    db: Database,
    q: Annotated[
        str, Query(min_length=2, max_length=80), AfterValidator(database_text)
    ],
    limit: Annotated[int, Query(ge=1, le=30)] = 15,
):
    query = q.strip()
    if len(query) < 2:
        raise HTTPException(422, "Enter at least two search characters")
    budget_search(user.id, identity.session_id, request)
    return await search_directory(db, user.id, query, min(limit, 15))


@router.patch("/me", response_model=PublicUser)
async def patch_me(changes: ProfileUpdate, user: CurrentUser, db: Database):
    return await update_profile(db, user, changes)
