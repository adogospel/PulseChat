from datetime import UTC, datetime, timedelta
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import func, or_, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Block,
    Conversation,
    ConversationRequest,
    Message,
    PulseLink,
    Report,
    RequestMute,
    User,
)
from app.repositories.conversation_repository import (
    create_direct,
    database_time,
    find_direct,
    find_member,
    find_peers,
    lock_conversation,
)
from app.repositories.safety_repository import is_blocked, lock_pair, pair_filter
from app.repositories.user_repository import find_user
from app.schemas.conversation import DirectoryUser
from app.schemas.lifecycle import Terms
from app.schemas.message import bigint_cursor
from app.schemas.safety import (
    Privacy,
    ReportInput,
    RequestAction,
    RequestInput,
    RequestView,
)
from app.services.abuse import budget, contacts, reports
from app.services.conversation_lifecycle import deadline_for, require_agreement_allowed
from app.services.conversation_service import get_conversation
from app.services.pulse_push import enqueue
from app.services.turnstile import verify_challenge
from app.websockets.events import event
from app.websockets.manager import manager


def notify_requests(*users: UUID) -> None:
    for user in users:
        manager.publish(user, event("requests.updated", {}))


def privacy_changed(first: UUID, second: UUID) -> None:
    for viewer, peer in ((first, second), (second, first)):
        manager.publish(viewer, event("relationship.updated", {"user_id": peer}))


async def set_privacy(db: AsyncSession, user: User, data: Privacy) -> Privacy:
    for field, value in data.model_dump().items():
        setattr(user, field, value)
    peers = await find_peers(db, user.id, unblocked=True)
    await db.commit()
    for peer in peers:
        manager.publish(peer, event("relationship.updated", {"user_id": user.id}))
    return data


def request_view(
    row: ConversationRequest, peer: User, viewer: UUID, *, redact: bool = False
) -> RequestView:
    state = row.state
    if state == "pending" and row.expires_at <= datetime.now(UTC):
        state = "expired"
    return RequestView(
        id=row.id,
        peer=DirectoryUser.model_validate(peer),
        incoming=row.recipient_id == viewer,
        seen=row.seen_at is not None,
        introduction="" if redact else row.introduction,
        state=state,
        conversation_id=row.conversation_id,
        created_at=row.created_at,
        expires_at=row.expires_at,
        terms=Terms.model_validate(row.retention_terms)
        if row.retention_terms
        else None,
    )


async def requests_for(db: AsyncSession, viewer: UUID) -> list[RequestView]:
    statement = (
        select(ConversationRequest, User, Conversation, func.clock_timestamp())
        .join(
            User,
            or_(
                (ConversationRequest.sender_id == viewer)
                & (User.id == ConversationRequest.recipient_id),
                (ConversationRequest.recipient_id == viewer)
                & (User.id == ConversationRequest.sender_id),
            ),
        )
        .outerjoin(Conversation, Conversation.id == ConversationRequest.conversation_id)
        .order_by(
            (ConversationRequest.state == "pending").desc(),
            ConversationRequest.created_at.desc(),
        )
        .limit(100)
    )
    return [
        request_view(
            row,
            peer,
            viewer,
            redact=bool(chat and chat.effective_state(now) == "expired"),
        )
        for row, peer, chat, now in await db.execute(statement)
    ]


async def mark_requests_seen(db: AsyncSession, viewer: UUID) -> None:
    result = await db.execute(
        update(ConversationRequest)
        .where(
            ConversationRequest.recipient_id == viewer,
            ConversationRequest.state == "pending",
            ConversationRequest.expires_at > datetime.now(UTC),
            ConversationRequest.seen_at.is_(None),
        )
        .values(seen_at=datetime.now(UTC))
    )
    await db.commit()
    if result.rowcount:
        notify_requests(viewer)


async def create_request(
    db: AsyncSession,
    user: User,
    data: RequestInput,
    *,
    contact_link_id: UUID | None = None,
) -> RequestView:
    sender, recipient = user.id, data.user_id
    if sender == recipient:
        raise HTTPException(404, "Recipient unavailable")
    if user.contact_restricted_until and user.contact_restricted_until > datetime.now(
        UTC
    ):
        raise HTTPException(403, "New contacts are temporarily restricted")
    budget(contacts, str(sender))
    await verify_challenge(data.challenge, "contact")
    await lock_pair(db, sender, recipient)
    if contact_link_id is not None:
        link = await db.get(
            PulseLink, contact_link_id, with_for_update=True, populate_existing=True
        )
        if (
            not link
            or link.kind != "contact"
            or link.owner_id != recipient
            or link.revoked_at
        ):
            raise HTTPException(404, "Contact link unavailable")
    peer = await find_user(db, recipient, lock=True)
    if (
        not peer
        or not peer.can_access
        or peer.visibility == "invisible"
        or not peer.allow_requests
        or await db.get(RequestMute, (recipient, sender))
        or await is_blocked(db, sender, recipient)
    ):
        raise HTTPException(404, "Recipient unavailable")
    now = await database_time(db)
    if contact_link_id is not None:
        await db.refresh(user)
        await require_agreement_allowed(db, sender, recipient, now)
    request_deadline = now + timedelta(days=7)
    if data.terms:
        deadline_for(data.terms, now)
        if data.terms.until:
            request_deadline = min(
                request_deadline, data.terms.until - timedelta(minutes=5)
            )
            if request_deadline <= now:
                raise HTTPException(422, "Choose a later deadline for this request")
    if await find_direct(db, sender, recipient):
        raise HTTPException(409, "Conversation already exists")
    pair = pair_filter(
        ConversationRequest.sender_id,
        ConversationRequest.recipient_id,
        sender,
        recipient,
    )
    await db.execute(
        update(ConversationRequest)
        .where(
            pair,
            ConversationRequest.state == "pending",
            ConversationRequest.expires_at <= now,
        )
        .values(state="expired")
    )
    too_recent = await db.scalar(
        select(ConversationRequest.id)
        .where(
            pair,
            or_(
                ConversationRequest.state == "pending",
                (ConversationRequest.sender_id == sender)
                & (ConversationRequest.state != "accepted")
                & (ConversationRequest.created_at > now - timedelta(days=1)),
            ),
        )
        .limit(1)
    )
    if too_recent:
        raise HTTPException(409, "A request already exists or was sent recently")
    row = ConversationRequest(
        sender_id=sender,
        recipient_id=recipient,
        introduction=data.introduction,
        expires_at=request_deadline,
        retention_terms=data.terms.model_dump(mode="json") if data.terms else None,
    )
    db.add(row)
    await db.flush()
    result = request_view(row, peer, sender)
    await enqueue(
        db,
        recipient,
        "request",
        f"request:{row.id}",
        actor_id=sender,
        request_id=row.id,
        deadline=row.expires_at,
    )
    await db.commit()
    notify_requests(sender, recipient)
    return result


async def decide_request(
    db: AsyncSession, viewer: UUID, request_id: UUID, action: RequestAction
) -> RequestView:
    row = await db.get(ConversationRequest, request_id)
    if not row or viewer not in (row.sender_id, row.recipient_id):
        raise HTTPException(404, "Request not found")
    sender, recipient = row.sender_id, row.recipient_id
    if viewer != (sender if action == "cancel" else recipient):
        raise HTTPException(403, "This action is unavailable")
    await lock_pair(db, sender, recipient)
    await db.refresh(row, with_for_update=True)
    peer_id = sender if viewer == recipient else recipient
    peer = await find_user(db, peer_id)
    if not peer:
        raise HTTPException(404, "Request not found")
    views = []
    if row.state != "pending" or row.expires_at <= datetime.now(UTC):
        raise HTTPException(409, "Request is no longer pending")
    if await is_blocked(db, sender, recipient):
        raise HTTPException(403, "This action is unavailable")
    row.state = {"accept": "accepted", "reject": "rejected", "cancel": "cancelled"}[
        action
    ]
    if action == "accept":
        now = await database_time(db)
        caller = await find_user(db, viewer)
        if (
            not peer.can_access
            or not caller
            or not caller.can_access
            or not caller.allow_requests
            or await db.get(RequestMute, (recipient, sender))
        ):
            raise HTTPException(404, "Recipient unavailable")
        if any(
            account.contact_restricted_until and account.contact_restricted_until > now
            for account in (caller, peer)
        ):
            raise HTTPException(403, "New contacts are temporarily restricted")
        terms = (
            Terms.model_validate(row.retention_terms)
            if row.retention_terms
            else Terms()
        )
        row.conversation_id, created = await create_direct(
            db, sender, recipient, mode=terms.mode, deadline=deadline_for(terms, now)
        )
        if not created:
            raise HTTPException(409, "A conversation is already active")
        views = [
            (
                member,
                await get_conversation(
                    db, member, row.conversation_id, manager.is_online
                ),
            )
            for member in (sender, recipient)
        ]
    result = request_view(row, peer, viewer)
    if action == "accept":
        await enqueue(
            db,
            sender,
            "accepted",
            f"accepted:{row.id}",
            actor_id=recipient,
            conversation_id=row.conversation_id,
            request_id=row.id,
        )
    await db.commit()
    notify_requests(sender, recipient)
    for member, view in views:
        manager.publish(
            member, event("conversation.updated", {"conversation": view.model_dump()})
        )
    return result


async def change_block(
    db: AsyncSession, user_id: UUID, peer_id: UUID, blocked: bool
) -> None:
    if user_id == peer_id or not await find_user(db, peer_id):
        raise HTTPException(404, "Recipient unavailable")
    await lock_pair(db, user_id, peer_id)
    if blocked:
        await db.execute(
            insert(Block)
            .values(blocker_id=user_id, blocked_id=peer_id)
            .on_conflict_do_nothing()
        )
        await db.execute(
            update(ConversationRequest)
            .where(
                pair_filter(
                    ConversationRequest.sender_id,
                    ConversationRequest.recipient_id,
                    user_id,
                    peer_id,
                ),
                ConversationRequest.state == "pending",
            )
            .values(state="cancelled")
        )
    else:
        row = await db.get(Block, (user_id, peer_id))
        if row:
            await db.delete(row)
    await db.commit()
    notify_requests(user_id, peer_id)
    privacy_changed(user_id, peer_id)


async def blocked_users(db: AsyncSession, viewer: UUID) -> list[DirectoryUser]:
    users = await db.scalars(
        select(User)
        .join(Block, Block.blocked_id == User.id)
        .where(Block.blocker_id == viewer)
        .order_by(User.username)
    )
    return [DirectoryUser.model_validate(user) for user in users]


async def submit_report(db: AsyncSession, viewer: UUID, data: ReportInput) -> None:
    budget(reports, str(viewer))
    await verify_challenge(data.challenge, "report")
    evidence = None
    try:
        if data.target_type == "message":
            item = await db.get(Message, int(bigint_cursor(data.target_ref)))
            if not item or not (
                member := await find_member(db, item.conversation_id, viewer)
            ):
                raise ValueError
            conversation = await lock_conversation(db, item.conversation_id)
            await db.refresh(member)
            if conversation.effective_state(
                await database_time(db)
            ) == "expired" or item.id <= (member.hidden_through or 0):
                raise ValueError
            subject, ref, evidence = item.sender_id, str(item.id), item.content
        elif data.target_type == "request":
            row = await db.get(ConversationRequest, UUID(data.target_ref))
            if not row or row.recipient_id != viewer:
                raise ValueError
            if row.conversation_id:
                chat = await lock_conversation(db, row.conversation_id)
                if chat and chat.effective_state(await database_time(db)) == "expired":
                    raise ValueError
            subject, ref, evidence = row.sender_id, str(row.id), row.introduction
        else:
            subject = UUID(data.target_ref)
            user = await find_user(db, subject)
            if not user:
                raise ValueError
            if user.visibility == "invisible" and not await find_direct(
                db, viewer, subject, active_only=False
            ):
                related = await db.scalar(
                    select(ConversationRequest.id)
                    .where(
                        ConversationRequest.sender_id == subject,
                        ConversationRequest.recipient_id == viewer,
                    )
                    .limit(1)
                )
                if not related:
                    raise ValueError
            ref = str(subject)
        if subject == viewer:
            raise ValueError
    except (ValueError, OverflowError):
        raise HTTPException(404, "Report target unavailable") from None
    row = await db.scalar(
        insert(Report)
        .values(
            reporter_id=viewer,
            subject_id=subject,
            target_type=data.target_type,
            target_ref=ref,
            category=data.category,
            description=data.description,
            evidence=evidence,
            evidence_expires_at=await database_time(db) + timedelta(days=90),
        )
        .on_conflict_do_nothing(constraint="uq_reports_per_target")
        .returning(Report.id)
    )
    if row is None:
        raise HTTPException(409, "This item was already reported")
    await db.commit()


async def expire_requests(db: AsyncSession) -> None:
    due = (
        select(ConversationRequest.id)
        .where(
            ConversationRequest.state == "pending",
            ConversationRequest.expires_at <= datetime.now(UTC),
        )
        .order_by(ConversationRequest.expires_at)
        .limit(200)
        .with_for_update(skip_locked=True)
    )
    rows = (
        await db.execute(
            update(ConversationRequest)
            .where(ConversationRequest.id.in_(due))
            .values(state="expired")
            .returning(ConversationRequest.sender_id, ConversationRequest.recipient_id)
        )
    ).all()
    await db.commit()
    notify_requests(*{user for pair in rows for user in pair})
