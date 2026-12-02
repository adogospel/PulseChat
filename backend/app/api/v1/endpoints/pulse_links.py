from uuid import UUID

from fastapi import APIRouter, Depends, Request

from app.dependencies.auth import CurrentUser, OptionalUser, require_frontend_origin
from app.dependencies.database import Database
from app.middleware.rate_limit import pulse_link_limit
from app.schemas.conversation import ConversationView
from app.schemas.pulse_link import (
    ContactLinkRequest,
    ContactLinkView,
    CreateContactLink,
    LinkInput,
    LinkPreview,
    LinkToken,
    LinkView,
    NewLink,
    PublicLinkPreview,
    PublicLinkToken,
)
from app.schemas.safety import RequestView
from app.services import pulse_links
from app.services.product_analytics import record_activity

router = APIRouter(prefix="/pulse-links", tags=["PulseLink"])
origin = [Depends(require_frontend_origin)]
link_attempt = [*origin, Depends(pulse_link_limit)]


@router.post(
    "/public-preview", dependencies=link_attempt, response_model=PublicLinkPreview
)
async def public_preview(
    data: PublicLinkToken, request: Request, db: Database, user: OptionalUser
):
    result = await pulse_links.public_preview(db, data.token, data.kind, user)
    if user and result.status == "active" and request.headers.get("sec-gpc") != "1":
        await record_activity(db, user.id, "open")
        await db.commit()
    return result


@router.get("/contact", response_model=ContactLinkView | None)
async def current_contact(user: CurrentUser, db: Database):
    return await pulse_links.current_contact(db, user)


@router.post(
    "/contact", dependencies=origin, response_model=ContactLinkView, status_code=201
)
async def create_contact(data: CreateContactLink, user: CurrentUser, db: Database):
    return await pulse_links.create_contact(db, user, data)


@router.post(
    "/contact/request",
    dependencies=link_attempt,
    response_model=RequestView,
    status_code=201,
)
async def request_contact(data: ContactLinkRequest, user: CurrentUser, db: Database):
    return await pulse_links.request_contact(db, user, data)


@router.get("", response_model=list[LinkView])
async def list_links(user: CurrentUser, db: Database):
    return await pulse_links.list_links(db, user)


@router.post("", dependencies=origin, response_model=NewLink, status_code=201)
async def create(data: LinkInput, user: CurrentUser, db: Database):
    return await pulse_links.create_link(db, user, data)


@router.post("/preview", dependencies=link_attempt, response_model=LinkPreview)
async def preview(data: LinkToken, user: CurrentUser, db: Database):
    return await pulse_links.preview(db, user, data.token)


@router.post(
    "/accept",
    dependencies=link_attempt,
    response_model=ConversationView,
    status_code=201,
)
async def accept(data: LinkToken, user: CurrentUser, db: Database):
    return await pulse_links.accept(db, user, data.token)


@router.post("/{id}/revoke", dependencies=origin, status_code=204)
async def revoke(id: UUID, user: CurrentUser, db: Database):
    await pulse_links.revoke(db, user, id)
