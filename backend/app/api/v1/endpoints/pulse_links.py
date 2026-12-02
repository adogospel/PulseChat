from uuid import UUID

from fastapi import APIRouter, Depends

from app.dependencies.auth import CurrentUser, require_frontend_origin
from app.dependencies.database import Database
from app.schemas.conversation import ConversationView
from app.schemas.pulse_link import LinkInput, LinkPreview, LinkToken, LinkView, NewLink
from app.services import pulse_links

router = APIRouter(prefix="/pulse-links", tags=["PulseLink"])
origin = [Depends(require_frontend_origin)]


@router.get("", response_model=list[LinkView])
async def list_links(user: CurrentUser, db: Database):
    return await pulse_links.list_links(db, user)


@router.post("", dependencies=origin, response_model=NewLink, status_code=201)
async def create(data: LinkInput, user: CurrentUser, db: Database):
    return await pulse_links.create_link(db, user, data)


@router.post("/preview", dependencies=origin, response_model=LinkPreview)
async def preview(data: LinkToken, user: CurrentUser, db: Database):
    return await pulse_links.preview(db, user, data.token)


@router.post(
    "/accept", dependencies=origin, response_model=ConversationView, status_code=201
)
async def accept(data: LinkToken, user: CurrentUser, db: Database):
    return await pulse_links.accept(db, user, data.token)


@router.post("/{id}/revoke", dependencies=origin, status_code=204)
async def revoke(id: UUID, user: CurrentUser, db: Database):
    await pulse_links.revoke(db, user, id)
