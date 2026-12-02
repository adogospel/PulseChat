from uuid import UUID

from fastapi import APIRouter, Depends

from app.core.config import settings
from app.dependencies.auth import CurrentUser, require_frontend_origin
from app.dependencies.database import Database
from app.schemas.conversation import DirectoryUser
from app.schemas.safety import (
    MessageChallenge,
    Privacy,
    ReportInput,
    RequestAction,
    RequestInput,
    RequestView,
)
from app.services import contact_safety as safety
from app.services.abuse import clear_message_challenge
from app.services.turnstile import challenge_required

router = APIRouter(prefix="/safety", tags=["safety"])
origin = [Depends(require_frontend_origin)]


@router.get("/challenge")
async def challenge():
    return {
        "required": challenge_required(),
        "site_key": settings.TURNSTILE_SITE_KEY or None,
    }


@router.get("/privacy", response_model=Privacy)
async def privacy(user: CurrentUser):
    return user


@router.patch("/privacy", response_model=Privacy, dependencies=origin)
async def set_privacy(data: Privacy, user: CurrentUser, db: Database):
    return await safety.set_privacy(db, user, data)


@router.get("/requests", response_model=list[RequestView])
async def requests(user: CurrentUser, db: Database):
    return await safety.requests_for(db, user.id)


@router.post(
    "/requests", response_model=RequestView, status_code=201, dependencies=origin
)
async def request_contact(data: RequestInput, user: CurrentUser, db: Database):
    return await safety.create_request(db, user, data)


@router.post("/requests/seen", status_code=204, dependencies=origin)
async def seen(user: CurrentUser, db: Database):
    await safety.mark_requests_seen(db, user.id)


@router.post("/requests/{id}/{action}", response_model=RequestView, dependencies=origin)
async def decide(id: UUID, action: RequestAction, user: CurrentUser, db: Database):
    return await safety.decide_request(db, user.id, id, action)


@router.get("/blocks", response_model=list[DirectoryUser])
async def blocks(user: CurrentUser, db: Database):
    return await safety.blocked_users(db, user.id)


@router.post("/blocks/{id}", status_code=204, dependencies=origin)
async def block(id: UUID, user: CurrentUser, db: Database):
    await safety.change_block(db, user.id, id, True)


@router.post("/blocks/{id}/remove", status_code=204, dependencies=origin)
async def unblock(id: UUID, user: CurrentUser, db: Database):
    await safety.change_block(db, user.id, id, False)


@router.post("/reports", status_code=204, dependencies=origin)
async def report(data: ReportInput, user: CurrentUser, db: Database):
    await safety.submit_report(db, user.id, data)


@router.post("/message-challenge", status_code=204, dependencies=origin)
async def solve_message_challenge(data: MessageChallenge, user: CurrentUser):
    await clear_message_challenge(user.id, data.challenge)
