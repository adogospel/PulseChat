import asyncio
import logging
from datetime import UTC, datetime, timedelta
from email.utils import parsedate_to_datetime
from hashlib import sha256
from uuid import UUID

import httpx
from fastapi import HTTPException
from sqlalchemy import delete, exists, func, or_, select
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import IntegrityError, SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.db.session import AsyncSessionLocal
from app.models import (
    Conversation,
    ConversationMember,
    ConversationRequest,
    Message,
    ProductActivity,
    PushDailyCount,
    PushJob,
    PushPreference,
    PushSubscription,
    RefreshToken,
    RequestMute,
    User,
)
from app.repositories.safety_repository import is_blocked
from app.repositories.token_repository import active_session
from app.repositories.user_repository import find_user
from app.schemas.push import PushPreferences, PushSettings, SubscribePush
from app.services.push_transport import encode, public_key, send_push

logger = logging.getLogger(__name__)
MAX_ATTEMPTS = 4
LIFETIME = timedelta(hours=1)
PREFERENCE = {
    "message": "messages",
    "request": "requests",
    "accepted": "requests",
    "expiry": "expiry",
    "security": "security",
}


async def get_settings(db: AsyncSession, user: UUID, session: UUID) -> PushSettings:
    preferences = await db.get(PushPreference, user)
    device = await db.scalar(
        select(PushSubscription).where(
            PushSubscription.session_id == session, PushSubscription.user_id == user
        )
    )
    now = datetime.now(UTC)
    return PushSettings(
        public_key=public_key(),
        subscribed=device is not None
        and (device.expires_at is None or device.expires_at > now),
        preferences=PushPreferences.model_validate(preferences)
        if preferences
        else PushPreferences(),
    )


async def subscribe(
    db: AsyncSession, user: UUID, session: UUID, data: SubscribePush
) -> None:
    if not public_key():
        raise HTTPException(503, "Web Push is unavailable")
    now = datetime.now(UTC)
    if data.expires_at and data.expires_at <= now:
        raise HTTPException(422, "Push subscription has expired")
    owner = await find_user(db, user, lock=True)
    if not owner or not await active_session(db, user, session):
        raise HTTPException(401, "Authentication required")
    digest = sha256(data.endpoint.encode()).hexdigest()
    device = await db.scalar(
        select(PushSubscription).where(
            PushSubscription.session_id == session, PushSubscription.user_id == user
        )
    )
    if device and device.endpoint_digest != digest:
        await db.delete(
            device
        )  # Discard pending jobs tied to the previous browser endpoint.
        await db.flush()
        device = None
    activated = device is None
    if activated:
        devices = (
            await db.scalars(
                select(PushSubscription.id)
                .where(PushSubscription.user_id == user)
                .limit(8)
            )
        ).all()
        if len(devices) >= 8:
            raise HTTPException(
                409, "Remove a device before enabling more notifications"
            )
        device = PushSubscription(user_id=user, session_id=session)
        db.add(device)
    device.endpoint, device.endpoint_digest = data.endpoint, digest
    device.p256dh, device.auth = data.keys.p256dh, data.keys.auth
    device.expires_at = data.expires_at
    try:
        if activated:
            await count_result(db, "activated", now)
        await db.commit()
    except IntegrityError:
        await db.rollback()
        raise HTTPException(
            409, "This browser is subscribed in another session"
        ) from None


async def unsubscribe(db: AsyncSession, user: UUID, session: UUID) -> None:
    await db.execute(
        delete(PushSubscription).where(
            PushSubscription.user_id == user, PushSubscription.session_id == session
        )
    )
    await db.commit()


async def set_preferences(db: AsyncSession, user: UUID, data: PushPreferences):
    values = data.model_dump()
    date = datetime.now(UTC).date() if data.analytics else None
    changes = {
        **values,
        "analytics_since": func.coalesce(PushPreference.analytics_since, date)
        if date
        else None,
    }
    if not data.analytics:
        changes["first_response_on"] = None
    await db.execute(
        insert(PushPreference)
        .values(user_id=user, analytics_since=date, **values)
        .on_conflict_do_update(index_elements=[PushPreference.user_id], set_=changes)
    )
    if not data.analytics:
        await db.execute(delete(ProductActivity).where(ProductActivity.user_id == user))
    await db.commit()
    return data


async def enqueue(
    db: AsyncSession, recipient: UUID, kind: str, event_key: str, **references
) -> None:
    if not public_key():
        return
    now = datetime.now(UTC)
    try:
        async with db.begin_nested():
            ids = await db.scalars(
                select(PushSubscription.id)
                .where(
                    PushSubscription.user_id == recipient,
                    or_(
                        PushSubscription.expires_at.is_(None),
                        PushSubscription.expires_at > now,
                    ),
                )
                .limit(8)
            )
            rows = [
                dict(
                    subscription_id=id,
                    kind=kind,
                    event_key=event_key,
                    available_at=now + timedelta(seconds=6),
                    **references,
                )
                for id in ids
            ]
            if rows:
                await db.execute(insert(PushJob).values(rows).on_conflict_do_nothing())
    except SQLAlchemyError:
        logger.warning("Could not enqueue Web Push")


async def schedule_expiry(db: AsyncSession) -> None:
    now = datetime.now(UTC)
    already_queued = exists().where(
        PushJob.subscription_id == PushSubscription.id,
        PushJob.kind == "expiry",
        PushJob.conversation_id == Conversation.id,
        PushJob.deadline == Conversation.expires_at,
    )
    rows = (
        await db.execute(
            select(PushSubscription.id, Conversation.id, Conversation.expires_at)
            .select_from(Conversation)
            .join(
                ConversationMember,
                ConversationMember.conversation_id == Conversation.id,
            )
            .join(
                PushSubscription, PushSubscription.user_id == ConversationMember.user_id
            )
            .where(
                Conversation.state == "active",
                Conversation.expires_at > now,
                Conversation.expires_at <= now + LIFETIME,
                ~already_queued,
            )
            .order_by(Conversation.expires_at)
            .limit(100)
        )
    ).all()
    if rows:
        await db.execute(
            insert(PushJob)
            .values(
                [
                    dict(
                        subscription_id=device,
                        kind="expiry",
                        conversation_id=conversation,
                        event_key=f"expiry:{conversation}:{deadline.isoformat()}",
                        deadline=deadline,
                        available_at=now,
                    )
                    for device, conversation, deadline in rows
                ]
            )
            .on_conflict_do_nothing()
        )
    await db.commit()


async def delivery_target(
    db: AsyncSession, job: PushJob, device: PushSubscription, now: datetime
) -> tuple[str, int] | None:
    if device.expires_at and device.expires_at <= now:
        return None
    if not await active_session(db, device.user_id, device.session_id):
        return None
    preference = await db.get(PushPreference, device.user_id)
    if preference and not getattr(preference, PREFERENCE[job.kind]):
        return None
    if job.actor_id:
        actor = await db.get(User, job.actor_id)
        if (
            not actor
            or not actor.can_access
            or await is_blocked(db, actor.id, device.user_id)
        ):
            return None
    deadline = min(job.created_at + LIFETIME, job.deadline or now + LIFETIME)
    path = "/contacts" if job.kind == "request" else "/settings"
    if job.request_id:
        request = await db.get(ConversationRequest, job.request_id)
        if not request:
            return None
        if job.kind == "request" and (
            request.recipient_id != device.user_id
            or request.state != "pending"
            or request.seen_at
            or request.expires_at <= now
        ):
            return None
        if job.kind == "accepted" and (
            request.sender_id != device.user_id or request.state != "accepted"
        ):
            return None
        if job.kind == "request":
            recipient = await db.get(User, device.user_id)
            if (
                not recipient
                or not recipient.allow_requests
                or await db.get(RequestMute, (device.user_id, request.sender_id))
            ):
                return None
            deadline = min(deadline, request.expires_at)
    if job.conversation_id:
        conversation = await db.get(Conversation, job.conversation_id)
        member = await db.scalar(
            select(ConversationMember).where(
                ConversationMember.conversation_id == job.conversation_id,
                ConversationMember.user_id == device.user_id,
            )
        )
        if (
            not member
            or not conversation
            or conversation.effective_state(now) != "active"
        ):
            return None
        peer_id = (
            conversation.user_high_id
            if conversation.user_low_id == device.user_id
            else conversation.user_low_id
        )
        if job.kind == "expiry":
            peer = await db.get(User, peer_id)
            if (
                job.deadline != conversation.expires_at
                or not peer
                or not peer.can_access
                or await is_blocked(db, device.user_id, peer_id)
            ):
                return None
        if job.message_id:
            if job.message_id <= max(
                member.last_read_message_id or 0, member.hidden_through or 0
            ):
                return None
            message = await db.get(Message, job.message_id)
            if not message or message.conversation_id != conversation.id:
                return None
        if conversation.expires_at:
            deadline = min(deadline, conversation.expires_at)
        path = f"/chat/{conversation.id}"
    remaining = int((deadline - now).total_seconds())
    return (path, remaining) if remaining > 0 else None


def retry_seconds(header: str | None, attempts: int, now: datetime) -> int:
    delay = 15 * 2 ** (attempts - 1)
    if header:
        try:
            received = (
                int(header)
                if header.isdigit()
                else int((parsedate_to_datetime(header) - now).total_seconds())
            )
            delay = max(delay, received)
        except (ValueError, TypeError, OverflowError):
            pass
    return min(delay, 900)


async def count_result(db: AsyncSession, outcome: str, now: datetime) -> None:
    await db.execute(
        insert(PushDailyCount)
        .values(day=now.date(), outcome=outcome, total=1)
        .on_conflict_do_update(
            index_elements=[PushDailyCount.day, PushDailyCount.outcome],
            set_={"total": PushDailyCount.total + 1},
        )
    )


async def deliver_one(client: httpx.AsyncClient, sessions=AsyncSessionLocal) -> bool:
    now = datetime.now(UTC)
    async with sessions.begin() as db:
        job = await db.scalar(
            select(PushJob)
            .where(
                PushJob.finished_at.is_(None),
                PushJob.available_at <= now,
            )
            .order_by(PushJob.available_at, PushJob.id)
            .with_for_update(skip_locked=True)
            .limit(1)
        )
        if not job:
            return False
        job.attempts += 1
        job.available_at = now + timedelta(seconds=30)
        id = job.id
    async with sessions() as db:
        job = await db.get(PushJob, id)
        if not job:
            return True
        device = await db.get(PushSubscription, job.subscription_id)
        target = await delivery_target(db, job, device, now) if device else None
        if device:
            db.expunge(device)
        db.expunge(job)
    outcome, header = "skipped", None
    if target and device and job.attempts <= MAX_ATTEMPTS:
        path, ttl = target
        topic = encode(sha256(f"{job.kind}:{path}".encode()).digest()[:24])
        try:
            status, header = await send_push(
                client,
                device,
                {"kind": job.kind, "path": path, "tag": topic},
                ttl,
                topic,
            )
            if 200 <= status < 300:
                outcome = "accepted"
            elif status in (404, 410):
                outcome = "gone"
            elif status == 429 or status >= 500:
                outcome = "temporary"
            else:
                outcome = "failed"
        except (httpx.RequestError, TimeoutError):
            outcome = "temporary"
        except ValueError:
            outcome = "failed"
    elif job.attempts > MAX_ATTEMPTS:
        outcome = "failed"

    now = datetime.now(UTC)
    async with sessions.begin() as db:
        current = await db.get(PushJob, id, with_for_update=True)
        if not current:
            return True
        if outcome != "skipped":
            await count_result(db, outcome, now)
        if outcome == "gone":
            await db.execute(
                delete(PushSubscription).where(
                    PushSubscription.id == job.subscription_id
                )
            )
            return True
        if outcome == "temporary" and current.attempts < MAX_ATTEMPTS:
            next_attempt = now + timedelta(
                seconds=retry_seconds(header, current.attempts, now)
            )
            if next_attempt < min(
                current.created_at + LIFETIME,
                current.deadline or next_attempt + LIFETIME,
            ):
                current.available_at = next_attempt
                return True
        current.finished_at = now
    return True


async def run() -> None:
    logging.getLogger("httpx").setLevel(logging.WARNING)
    async with httpx.AsyncClient(
        timeout=7, follow_redirects=False, trust_env=False
    ) as client:
        while True:
            try:
                async with AsyncSessionLocal() as db:
                    await schedule_expiry(db)
                for _ in range(16):
                    if not await deliver_one(client):
                        break
            except (SQLAlchemyError, OSError):
                logger.warning("Web Push worker could not finish a batch")
            await asyncio.sleep(5)


async def prune(db: AsyncSession) -> None:
    now = datetime.now(UTC)
    expired = (
        select(PushSubscription.id)
        .where(
            or_(
                PushSubscription.expires_at <= now,
                ~exists().where(
                    RefreshToken.session_id == PushSubscription.session_id,
                    RefreshToken.user_id == PushSubscription.user_id,
                    RefreshToken.revoked_at.is_(None),
                    RefreshToken.expires_at > now,
                ),
            )
        )
        .limit(500)
    )
    await db.execute(delete(PushSubscription).where(PushSubscription.id.in_(expired)))
    finished = (
        select(PushJob.id)
        .where(
            or_(
                PushJob.finished_at < now - timedelta(days=2),
                PushJob.created_at < now - timedelta(days=3),
            )
        )
        .limit(500)
    )
    await db.execute(delete(PushJob).where(PushJob.id.in_(finished)))
    cutoff = now.date() - timedelta(days=35)
    await db.execute(delete(ProductActivity).where(ProductActivity.day < cutoff))
    await db.execute(delete(PushDailyCount).where(PushDailyCount.day < cutoff))
