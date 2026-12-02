from uuid import UUID

from fastapi import APIRouter, Depends

from app.dependencies.auth import CurrentUser, require_frontend_origin
from app.dependencies.database import Database
from app.schemas.lifecycle import Decision, OfferInput, OfferView, Preference
from app.services import conversation_lifecycle as lifecycle
from app.websockets.manager import manager

router = APIRouter(prefix="/conversations", tags=["conversation lifecycle"])
origin = [Depends(require_frontend_origin)]


@router.post("/{id}/close", dependencies=origin, status_code=204)
async def close(id: UUID, user: CurrentUser, db: Database):
    async with manager.conversation_lock(id):
        await lifecycle.close(db, id, user.id)


@router.post("/{id}/archive", dependencies=origin, status_code=204)
async def archive(id: UUID, data: Preference, user: CurrentUser, db: Database):
    await lifecycle.archive(db, id, user.id, data.enabled)


@router.post("/{id}/clear-history", dependencies=origin, status_code=204)
async def clear_history(id: UUID, user: CurrentUser, db: Database):
    async with manager.conversation_lock(id):
        await lifecycle.clear_history(db, id, user.id)


@router.post("/{id}/request-mute", dependencies=origin, status_code=204)
async def mute_requests(id: UUID, data: Preference, user: CurrentUser, db: Database):
    await lifecycle.mute_requests(db, id, user.id, data.enabled)


@router.get("/{id}/retention-offer", response_model=OfferView | None)
async def read_offer(id: UUID, user: CurrentUser, db: Database):
    return await lifecycle.read_offer(db, id, user.id)


@router.post(
    "/{id}/retention-offer",
    response_model=OfferView,
    dependencies=origin,
    status_code=201,
)
async def propose(id: UUID, data: OfferInput, user: CurrentUser, db: Database):
    return await lifecycle.propose(db, id, user.id, data)


@router.post("/{id}/retention-offer/{offer_id}", dependencies=origin, status_code=204)
async def decide(
    id: UUID, offer_id: UUID, data: Decision, user: CurrentUser, db: Database
):
    async with manager.conversation_lock(id):
        await lifecycle.decide(db, id, user.id, offer_id, data.action)
