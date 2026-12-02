from datetime import datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.middleware.rate_limit import AttemptLimit
from app.models import PulseLink, RequestMute, User
from app.repositories.conversation_repository import (
    create_direct,
    database_time,
    find_direct,
)
from app.repositories.safety_repository import is_blocked, lock_pair
from app.repositories.user_repository import find_user
from app.schemas.lifecycle import Terms
from app.schemas.pulse_link import (
    ContactLinkRequest,
    ContactLinkView,
    CreateContactLink,
    LinkInput,
    LinkKind,
    LinkPreview,
    LinkView,
    NewLink,
    PublicLinkPreview,
    PublicSender,
)
from app.schemas.safety import RequestInput
from app.services.abuse import budget, contacts
from app.services.contact_safety import create_request
from app.services.conversation_lifecycle import (
    deadline_for,
    lifecycle_event,
    require_agreement_allowed,
)
from app.services.conversation_service import get_conversation
from app.services.product_analytics import record_activity
from app.services.turnstile import verify_challenge
from app.websockets.manager import manager

token_attempts = AttemptLimit(20, 60)


def unavailable():
    return HTTPException(404, "PulseLink unavailable")


def link_digest(token: str) -> str:
    return sha256(token.encode("ascii")).hexdigest()


def link_view(row: PulseLink) -> LinkView:
    return LinkView(
        id=row.id,
        terms=Terms.model_validate(row.terms),
        expires_at=row.expires_at,
        created_at=row.created_at,
    )


def active_invites():
    return select(PulseLink).where(
        PulseLink.kind == "invite",
        PulseLink.expires_at > func.clock_timestamp(),
        PulseLink.used_at.is_(None),
        PulseLink.revoked_at.is_(None),
    )


async def list_links(db: AsyncSession, owner: User):
    rows = await db.scalars(
        active_invites()
        .where(PulseLink.owner_id == owner.id)
        .order_by(PulseLink.expires_at.desc())
        .limit(10)
    )
    return [link_view(row) for row in rows]


def link_available(owner: User | None, kind: str, now: datetime) -> bool:
    return bool(
        owner
        and owner.can_access
        and owner.visibility != "invisible"
        and (kind != "contact" or owner.allow_requests)
        and (
            not owner.contact_restricted_until or owner.contact_restricted_until <= now
        )
    )


async def lock_owner(
    db: AsyncSession, owner: User, kind: LinkKind, challenge: str | None
):
    budget(contacts, str(owner.id))
    await verify_challenge(challenge, "contact")
    locked = await find_user(db, owner.id, lock=True)
    now = await database_time(db)
    if not link_available(locked, kind, now):
        raise HTTPException(
            403, "Your privacy or safety settings restrict new contacts"
        )
    return now


async def create_link(db: AsyncSession, owner: User, data: LinkInput) -> NewLink:
    now = await lock_owner(db, owner, "invite", data.challenge)
    deadline_for(data.terms, now)
    if len(await list_links(db, owner)) >= 10:
        raise HTTPException(409, "You already have ten active invitations")
    token = token_urlsafe(32)
    expires = now + timedelta(minutes=data.expires_in_minutes)
    if data.terms.until:
        expires = min(expires, data.terms.until - timedelta(minutes=5))
        if expires <= now:
            raise HTTPException(
                422, "Choose a later custom deadline for this invitation"
            )
    row = PulseLink(
        owner_id=owner.id,
        digest=link_digest(token),
        terms=data.terms.model_dump(mode="json"),
        kind="invite",
        created_at=now,
        expires_at=expires,
    )
    db.add(row)
    await db.flush()
    result = NewLink(**link_view(row).model_dump(), token=token)
    await db.commit()
    return result


async def current_contact(db: AsyncSession, owner: User) -> ContactLinkView | None:
    row = await db.scalar(
        select(PulseLink).where(
            PulseLink.kind == "contact",
            PulseLink.owner_id == owner.id,
            PulseLink.revoked_at.is_(None),
        )
    )
    return (
        ContactLinkView(id=row.id, code=row.public_code, created_at=row.created_at)
        if row
        else None
    )


async def create_contact(
    db: AsyncSession, owner: User, data: CreateContactLink
) -> ContactLinkView:
    now = await lock_owner(db, owner, "contact", data.challenge)
    existing = await current_contact(db, owner)
    if existing:
        return existing
    code = token_urlsafe(32)
    row = PulseLink(
        owner_id=owner.id,
        digest=link_digest(code),
        kind="contact",
        public_code=code,
        created_at=now,
        terms=Terms(mode="permanent").model_dump(mode="json"),
    )
    db.add(row)
    await db.flush()
    result = ContactLinkView(id=row.id, code=code, created_at=now)
    await db.commit()
    return result


async def public_preview(
    db: AsyncSession, token: str, kind: LinkKind, user: User | None
) -> PublicLinkPreview:
    row = await db.scalar(
        select(PulseLink).where(
            PulseLink.kind == kind,
            PulseLink.digest == link_digest(token),
        )
    )
    if row is None or (
        user and user.id != row.owner_id and await is_blocked(db, user.id, row.owner_id)
    ):
        return PublicLinkPreview(status="invalid")
    now = await database_time(db)
    if row.used_at:
        return PublicLinkPreview(status="consumed")
    if row.revoked_at:
        return PublicLinkPreview(status="revoked")
    if row.expires_at and row.expires_at <= now:
        return PublicLinkPreview(status="expired")
    sender = await find_user(db, row.owner_id)
    if not sender or not link_available(sender, kind, now):
        return PublicLinkPreview(status="invalid")
    return PublicLinkPreview(
        status="active",
        sender=PublicSender.model_validate(sender)
        if sender.visibility == "public"
        else None,
        terms=Terms.model_validate(row.terms) if kind == "invite" else None,
    )


async def request_contact(db: AsyncSession, user: User, data: ContactLinkRequest):
    budget(token_attempts, str(user.id))
    row = await db.scalar(
        select(PulseLink).where(
            PulseLink.kind == "contact",
            PulseLink.digest == link_digest(data.token),
            PulseLink.revoked_at.is_(None),
        )
    )
    if row is None or row.owner_id == user.id:
        raise unavailable()
    return await create_request(
        db,
        user,
        RequestInput(
            user_id=row.owner_id,
            introduction=data.introduction,
            challenge=data.challenge,
        ),
        contact_link_id=row.id,
    )


async def check_eligibility(
    db: AsyncSession, row: PulseLink, recipient: User, now: datetime
) -> User:
    if row.owner_id == recipient.id or not recipient.allow_requests:
        raise unavailable()
    if await db.get(RequestMute, (recipient.id, row.owner_id)):
        raise unavailable()
    try:
        await require_agreement_allowed(db, row.owner_id, recipient.id, now)
    except HTTPException:
        raise unavailable() from None
    sender = await find_user(db, row.owner_id)
    if not sender or not link_available(sender, "invite", now):
        raise unavailable()
    return sender


async def preview(db: AsyncSession, recipient: User, token: str) -> LinkPreview:
    budget(token_attempts, str(recipient.id))
    row = await db.scalar(
        active_invites().where(PulseLink.digest == link_digest(token))
    )
    if row is None:
        raise unavailable()
    sender = await check_eligibility(db, row, recipient, await database_time(db))
    return LinkPreview(
        **link_view(row).model_dump(),
        sender=PublicSender.model_validate(sender)
        if sender.visibility == "public"
        else None,
    )


async def accept(db: AsyncSession, recipient: User, token: str):
    budget(token_attempts, str(recipient.id))
    digest = link_digest(token)
    row = await db.scalar(active_invites().where(PulseLink.digest == digest))
    if row is None or row.owner_id == recipient.id:
        raise unavailable()
    await lock_pair(db, row.owner_id, recipient.id)
    row = await db.scalar(
        active_invites()
        .where(PulseLink.digest == digest)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if row is None:
        raise unavailable()
    accounts = await db.scalars(
        select(User)
        .where(User.id.in_((row.owner_id, recipient.id)))
        .order_by(User.id)
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if len(accounts.all()) != 2:
        raise unavailable()
    now = await database_time(db)
    if row.expires_at is None or row.expires_at <= now:
        raise unavailable()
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
    await record_activity(db, recipient.id, "accept")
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
