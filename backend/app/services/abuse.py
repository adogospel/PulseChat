from collections import OrderedDict
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from time import monotonic
from uuid import UUID

from fastapi import HTTPException, Request
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.middleware.rate_limit import AttemptLimit
from app.models import User
from app.services.turnstile import challenge_required, verify_challenge

identities = AttemptLimit(settings.IDENTITY_LIMIT, 3600)
contacts = AttemptLimit(settings.REQUEST_LIMIT, 3600)
directory = AttemptLimit(settings.SEARCH_LIMIT)
directory_ip = AttemptLimit(settings.SEARCH_LIMIT * 5)
reports = AttemptLimit(settings.REPORT_LIMIT, 3600)
messages = AttemptLimit(settings.MESSAGE_LIMIT, 10)
repeated = AttemptLimit(3, 30)
escalations = AttemptLimit(3, 600)
challenge_flags: OrderedDict[UUID, float] = OrderedDict()


@dataclass
class MessageRestricted(Exception):
    retry_after: int
    suspend: bool = False
    challenge: bool = False


def budget(limiter: AttemptLimit, key: str) -> None:
    retry = limiter.consume(key)
    if retry:
        raise HTTPException(
            429,
            "Too many attempts. Try again shortly.",
            headers={"Retry-After": str(retry)},
        )


def budget_identity(request: Request) -> None:
    budget(identities, request.client.host if request.client else "unknown")


def budget_search(user_id: UUID, session_id: UUID, request: Request) -> None:
    budget(directory, f"user:{user_id}")
    budget(directory, f"session:{session_id}")
    budget(directory_ip, request.client.host if request.client else "unknown")


def guard_message(user: User, conversation_id: UUID, content: str) -> None:
    sweep_flags()
    now = datetime.now(UTC)
    if user.contact_restricted_until and user.contact_restricted_until > now:
        raise MessageRestricted(
            max(1, int((user.contact_restricted_until - now).total_seconds()))
        )
    if user.suspended_until and user.suspended_until > now:
        raise MessageRestricted(
            max(1, int((user.suspended_until - now).total_seconds())),
            challenge=user.id in challenge_flags,
        )
    fingerprint = sha256(" ".join(content.casefold().split()).encode()).hexdigest()
    retry = messages.consume(str(user.id)) or repeated.consume(
        f"{user.id}:{conversation_id}:{fingerprint}"
    )
    if retry or user.id in challenge_flags:
        suspend = bool(escalations.consume(str(user.id)))
        strikes = escalations.attempts.get(str(user.id), (0, 0))[1]
        if challenge_required() and strikes >= 2 and user.id not in challenge_flags:
            if len(challenge_flags) < 4096:
                challenge_flags[user.id] = monotonic() + 600
        raise MessageRestricted(
            600 if suspend else retry or 1, suspend, user.id in challenge_flags
        )


def sweep_flags() -> None:
    now = monotonic()
    while challenge_flags and next(iter(challenge_flags.values())) <= now:
        challenge_flags.popitem(last=False)


async def clear_message_challenge(user_id: UUID, token: str) -> None:
    sweep_flags()
    if user_id in challenge_flags:
        await verify_challenge(token, "message")
        challenge_flags.pop(user_id, None)


async def suspend_sender(db: AsyncSession, user_id: UUID) -> None:
    await db.execute(
        update(User)
        .where(User.id == user_id)
        .values(suspended_until=datetime.now(UTC) + timedelta(minutes=10))
    )
