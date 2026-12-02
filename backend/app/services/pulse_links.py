from datetime import timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import new_refresh_token, refresh_digest
from app.middleware.rate_limit import AttemptLimit
from app.models import PulseLink, RequestMute, User
from app.repositories.conversation_repository import (
    create_direct,
    database_time,
    find_direct,
)
from app.repositories.safety_repository import lock_pair
from app.repositories.user_repository import find_user
from app.schemas.conversation import DirectoryUser
from app.schemas.lifecycle import Terms
from app.schemas.pulse_link import LinkInput, LinkPreview, LinkView, NewLink
from app.services.abuse import budget, contacts
from app.services.conversation_lifecycle import (
    deadline_for,
    lifecycle_event,
    require_agreement_allowed,
)
from app.services.conversation_service import get_conversation
from app.services.turnstile import verify_challenge
from app.websockets.manager import manager

token_attempts = AttemptLimit(20, 60)


def unavailable():
    return HTTPException(404, "Invitation unavailable")


def link_view(row: PulseLink) -> LinkView:
    return LinkView(
        id=row.id, terms=Terms.model_validate(row.terms), expires_at=row.expires_at
    )


def active_links():
    return select(PulseLink).where(
        PulseLink.expires_at > func.clock_timestamp(),
        PulseLink.used_at.is_(None),
        PulseLink.revoked_at.is_(None),
    )


async def list_links(db: AsyncSession, owner: User):
    rows = await db.scalars(
        active_links()
        .where(PulseLink.owner_id == owner.id)
        .order_by(PulseLink.expires_at.desc())
        .limit(10)
    )
    return [link_view(row) for row in rows]


async def create_link(db: AsyncSession, owner: User, data: LinkInput) -> NewLink:
    budget(contacts, str(owner.id))
    await verify_challenge(data.challenge, "contact")
    locked = await find_user(db, owner.id, lock=True)
    now = await database_time(db)
    if (
        not locked
        or not locked.can_access
        or (locked.contact_restricted_until and locked.contact_restricted_until > now)
    ):
        raise HTTPException(403, "New contacts are temporarily restricted")
    deadline_for(data.terms, now)
    if len(await list_links(db, owner)) >= 10:
        raise HTTPException(409, "You already have ten active invitations")
    token = new_refresh_token()
    expires = now + timedelta(hours=24)
    if data.terms.until:
        expires = min(expires, data.terms.until - timedelta(minutes=5))
        if expires <= now:
            raise HTTPException(
                422, "Choose a later custom deadline for this invitation"
            )
    row = PulseLink(
        owner_id=owner.id,
        digest=refresh_digest(token),
        terms=data.terms.model_dump(mode="json"),
        expires_at=expires,
    )
    db.add(row)
    await db.flush()
    result = NewLink(**link_view(row).model_dump(), token=token)
    await db.commit()
    return result


async def check_eligibility(db: AsyncSession, row: PulseLink, recipient: User, now):
    if row.owner_id == recipient.id or not recipient.allow_requests:
        raise unavailable()
    if await db.get(RequestMute, (recipient.id, row.owner_id)):
        raise unavailable()
    try:
        await require_agreement_allowed(db, row.owner_id, recipient.id, now)
    except HTTPException:
        raise unavailable() from None
    sender = await find_user(db, row.owner_id)
    return sender


async def preview(db: AsyncSession, recipient: User, token: str) -> LinkPreview:
    budget(token_attempts, str(recipient.id))
    row = await db.scalar(
        active_links().where(PulseLink.digest == refresh_digest(token))
    )
    if row is None:
        raise unavailable()
    sender = await check_eligibility(db, row, recipient, await database_time(db))
    return LinkPreview(
        **link_view(row).model_dump(), sender=DirectoryUser.model_validate(sender)
    )


async def accept(db: AsyncSession, recipient: User, token: str):
    budget(token_attempts, str(recipient.id))
    digest = refresh_digest(token)
    row = await db.scalar(active_links().where(PulseLink.digest == digest))
    if row is None:
        raise unavailable()
    await lock_pair(db, row.owner_id, recipient.id)
    row = await db.scalar(
        active_links()
        .where(PulseLink.digest == digest)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise unavailable()
    now = await database_time(db)
    await db.refresh(recipient)
    await check_eligibility(db, row, recipient, now)
    if await find_direct(db, row.owner_id, recipient.id):
        raise HTTPException(409, "There is already an active conversation")
    terms = Terms.model_validate(row.terms)
    id, created = await create_direct(
        db,
        row.owner_id,
        recipient.id,
        mode=terms.mode,
        deadline=deadline_for(terms, now),
    )
    if not created:
        raise HTTPException(409, "There is already an active conversation")
    row.used_at = now
    result = await get_conversation(db, recipient.id, id, manager.is_online)
    await db.commit()
    lifecycle_event(id, row.owner_id, recipient.id)
    return result


async def revoke(db: AsyncSession, owner: User, id: UUID) -> None:
    row = await db.scalar(
        select(PulseLink)
        .where(PulseLink.id == id, PulseLink.owner_id == owner.id)
        .with_for_update()
    )
    if row is None:
        raise unavailable()
    row.revoked_at = row.revoked_at or await database_time(db)
    await db.commit()
