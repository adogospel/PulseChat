from datetime import datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import case, delete, func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.exceptions import ConversationUnavailable
from app.models import (
    Conversation,
    ConversationMember,
    ConversationRequest,
    Message,
    RequestMute,
    RetentionOffer,
)
from app.repositories.conversation_repository import (
    database_time,
    find_direct,
    find_member,
    lock_conversation,
)
from app.repositories.safety_repository import is_blocked, lock_pair
from app.repositories.user_repository import find_user
from app.schemas.lifecycle import OfferInput, OfferView, State, Terms
from app.services.conversation_service import conversation_peer
from app.websockets.events import event
from app.websockets.manager import manager

MESSAGE_BATCH = 500


def deadline_for(terms: Terms, now: datetime) -> datetime | None:
    if terms.seconds is not None:
        return now + timedelta(seconds=terms.seconds)
    if terms.until is not None and not now + timedelta(
        minutes=5
    ) <= terms.until <= now + timedelta(days=30):
        raise HTTPException(422, "Custom deadlines must be 5 minutes to 30 days away")
    return terms.until


def lifecycle_event(
    id: UUID,
    *users: UUID,
    discard_history: bool = False,
    expired: bool = False,
    hidden_through: str | None = None,
) -> None:
    frame = event(
        "conversation.lifecycle",
        {
            "conversation_id": id,
            "discard_history": discard_history,
            "expired": expired,
            "hidden_through": hidden_through,
        },
    )
    for user in users:
        manager.publish(user, frame)


async def access(db: AsyncSession, id: UUID, user: UUID, *, pair: bool = False):
    try:
        peer = await conversation_peer(db, id, user)
    except ConversationUnavailable:
        raise HTTPException(404, "Conversation not found") from None
    if pair:
        await lock_pair(db, user, peer)
    row = await lock_conversation(db, id)
    if row is None:
        raise HTTPException(404, "Conversation not found")
    return row, peer, await database_time(db)


async def close(db: AsyncSession, id: UUID, user: UUID) -> None:
    row, peer, now = await access(db, id, user, pair=True)
    if row.effective_state(now) == "active":
        row.state = "closed"
        row.closed_at = now
        await db.execute(
            delete(RetentionOffer).where(RetentionOffer.conversation_id == id)
        )
    await db.commit()
    lifecycle_event(id, user, peer)


async def archive(db: AsyncSession, id: UUID, user: UUID, enabled: bool) -> None:
    _, _, now = await access(db, id, user)
    member = await find_member(db, id, user)
    member.archived_at = now if enabled else None
    await db.commit()
    lifecycle_event(id, user)


async def clear_history(db: AsyncSession, id: UUID, user: UUID) -> None:
    row, _, now = await access(db, id, user)
    member = await find_member(db, id, user)
    if row.effective_state(now) != "expired":
        watermark = await db.scalar(
            select(func.max(Message.id)).where(Message.conversation_id == id)
        )
        if watermark is not None:
            member.hidden_through = max(watermark, member.hidden_through or 0)
    await db.commit()
    lifecycle_event(
        id, user, discard_history=True, hidden_through=str(member.hidden_through or 0)
    )


async def mute_requests(db: AsyncSession, id: UUID, user: UUID, enabled: bool) -> None:
    _, peer, _ = await access(db, id, user, pair=True)
    if enabled:
        await db.execute(
            insert(RequestMute)
            .values(owner_id=user, peer_id=peer)
            .on_conflict_do_nothing()
        )
        await db.execute(
            update(ConversationRequest)
            .where(
                ConversationRequest.sender_id == peer,
                ConversationRequest.recipient_id == user,
                ConversationRequest.state == "pending",
            )
            .values(state="cancelled")
        )
    else:
        await db.execute(
            delete(RequestMute).where(
                RequestMute.owner_id == user, RequestMute.peer_id == peer
            )
        )
    await db.commit()
    lifecycle_event(id, user)
    if enabled:
        for member in (user, peer):
            manager.publish(member, event("requests.updated", {}))


def offer_view(row: RetentionOffer) -> OfferView:
    return OfferView(
        id=row.id,
        proposer_id=row.proposer_id,
        terms=Terms.model_validate(row.terms),
        reopen=row.reopen,
        expires_at=row.expires_at,
    )


async def read_offer(db: AsyncSession, id: UUID, user: UUID) -> OfferView | None:
    row, _, now = await access(db, id, user)
    offer = await db.get(RetentionOffer, id)
    if offer and offer.expires_at > now and row.effective_state(now) != "expired":
        return offer_view(offer)
    return None


async def require_agreement_allowed(
    db: AsyncSession, user: UUID, peer: UUID, now: datetime
) -> None:
    if await is_blocked(db, user, peer):
        raise HTTPException(403, "This conversation is restricted")
    for id in (user, peer):
        account = await find_user(db, id)
        if (
            not account
            or not account.can_access
            or (
                account.contact_restricted_until
                and account.contact_restricted_until > now
            )
        ):
            raise HTTPException(403, "This conversation is restricted")


def validate_change(state: State, offer: OfferInput) -> None:
    if state == "expired" or (state == "closed") != offer.reopen:
        raise HTTPException(409, "This conversation cannot accept that change")


async def propose(
    db: AsyncSession, id: UUID, user: UUID, data: OfferInput
) -> OfferView:
    row, peer, now = await access(db, id, user, pair=True)
    await require_agreement_allowed(db, user, peer, now)
    validate_change(row.effective_state(now), data)
    if data.reopen and await db.get(RequestMute, (peer, user)):
        raise HTTPException(403, "This contact does not accept reopening requests")
    deadline_for(data.terms, now)
    previous = await db.get(RetentionOffer, id)
    if previous and previous.expires_at > now:
        raise HTTPException(409, "A proposal is already pending")
    expires_at = now + timedelta(days=2)
    if row.expires_at and row.expires_at > now:
        expires_at = min(expires_at, row.expires_at)
    if data.terms.until:
        expires_at = min(expires_at, data.terms.until - timedelta(minutes=5))
    if expires_at <= now:
        raise HTTPException(422, "Choose a later deadline for this proposal")
    values = dict(
        id=uuid4(),
        proposer_id=user,
        terms=data.terms.model_dump(mode="json"),
        reopen=data.reopen,
        expires_at=expires_at,
    )
    if previous:
        for field, value in values.items():
            setattr(previous, field, value)
        offer = previous
    else:
        offer = RetentionOffer(conversation_id=id, **values)
        db.add(offer)
    result = offer_view(offer)
    await db.commit()
    lifecycle_event(id, user, peer)
    return result


async def decide(
    db: AsyncSession, id: UUID, user: UUID, offer_id: UUID, action: str
) -> None:
    row, peer, now = await access(db, id, user, pair=True)
    offer = await db.get(RetentionOffer, id)
    if not offer or offer.id != offer_id or offer.expires_at <= now:
        raise HTTPException(409, "This proposal is no longer pending")
    if (user == offer.proposer_id) != (action == "cancel"):
        raise HTTPException(403, "Only the other participant can accept or decline")
    if action == "accept":
        await require_agreement_allowed(db, user, peer, now)
        terms = Terms.model_validate(offer.terms)
        change = OfferInput(terms=terms, reopen=offer.reopen)
        validate_change(row.effective_state(now), change)
        if offer.reopen:
            if await db.get(RequestMute, (user, offer.proposer_id)):
                raise HTTPException(
                    403, "This contact does not accept reopening requests"
                )
            other = await find_direct(db, user, peer)
            if other and other != id:
                raise HTTPException(409, "There is already an active conversation")
            await db.execute(
                update(Conversation)
                .where(
                    Conversation.id != id,
                    Conversation.user_low_id == row.user_low_id,
                    Conversation.user_high_id == row.user_high_id,
                    Conversation.state == "active",
                    Conversation.expires_at <= now,
                )
                .values(
                    state=case(
                        (Conversation.retention_mode == "ephemeral", "expired"),
                        else_="closed",
                    ),
                    closed_at=Conversation.expires_at,
                )
            )
        row.state = "active"
        row.closed_at = None
        row.retention_mode = terms.mode
        row.expires_at = deadline_for(terms, now)
    await db.delete(offer)
    await db.commit()
    lifecycle_event(id, user, peer)


async def sweep_one(db: AsyncSession) -> bool:
    row = await db.scalar(
        select(Conversation)
        .where(
            Conversation.expires_at <= func.clock_timestamp(),
            Conversation.purged_at.is_(None),
            or_(
                Conversation.state == "active",
                Conversation.retention_mode == "ephemeral",
            ),
        )
        .order_by(Conversation.expires_at, Conversation.id)
        .limit(1)
        .with_for_update(skip_locked=True)
    )
    if row is None:
        return False
    row.closed_at = row.closed_at or row.expires_at
    row.state = "expired" if row.retention_mode == "ephemeral" else "closed"
    erase = row.state == "expired"
    id, low, high = row.id, row.user_low_id, row.user_high_id
    await db.execute(delete(RetentionOffer).where(RetentionOffer.conversation_id == id))
    if erase:
        await db.execute(
            update(ConversationMember)
            .where(ConversationMember.conversation_id == id)
            .values(last_read_message_id=None, hidden_through=None)
        )
        batch = (
            select(Message.id)
            .where(Message.conversation_id == id)
            .order_by(Message.id.desc())
            .limit(MESSAGE_BATCH)
        )
        result = await db.execute(delete(Message).where(Message.id.in_(batch)))
        if result.rowcount < MESSAGE_BATCH:
            await db.execute(
                update(ConversationRequest)
                .where(ConversationRequest.conversation_id == id)
                .values(introduction="")
            )
            row.purged_at = await database_time(db)
    await db.commit()
    lifecycle_event(id, low, high, discard_history=erase, expired=erase)
    return True
