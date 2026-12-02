from datetime import UTC, datetime, timedelta
from hmac import compare_digest
from uuid import UUID, uuid4

from sqlalchemy import select
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import InvalidCredentials, InvalidSession, RegistrationConflict
from app.core.security import (
    create_access_token,
    hash_password,
    new_pulse_id,
    new_refresh_token,
    refresh_digest,
    verify_password,
)
from app.models import RefreshToken, User
from app.repositories.token_repository import (
    active_session,
    find_token,
    find_token_owner,
    list_sessions,
    revoke_session,
    revoke_user_sessions,
)
from app.repositories.user_repository import find_by_identifier, find_user
from app.schemas.auth import (
    AuthSession,
    DeviceSession,
    GuestInput,
    LoginInput,
    RecoveredSession,
    RegisterInput,
)
from app.schemas.user import PublicUser
from app.services.pulse_push import enqueue
from app.websockets.manager import manager

GUEST_COOKIE_DAYS = 365
# A sentinel keeps the deadline compatible with SQL range filters.
GUEST_SESSION_NO_EXPIRY = datetime(9999, 1, 1, tzinfo=UTC)


async def register(db: AsyncSession, data: RegisterInput) -> User:
    user = User(
        username=data.username,
        email=data.email,
        display_name=data.display_name,
        password_hash=await hash_password(data.password),
    )
    db.add(user)
    try:
        await db.commit()
    except IntegrityError as error:
        await db.rollback()
        if getattr(error.orig, "sqlstate", None) == "23505":
            raise RegistrationConflict from None
        raise
    return user


def session_response(user: User, session_id: UUID) -> AuthSession:
    return AuthSession(
        access_token=create_access_token(user.id, session_id),
        user=PublicUser.model_validate(user),
    )


async def login(
    db: AsyncSession, data: LoginInput, device: str | None = None
) -> tuple[AuthSession, str, datetime]:
    user = await find_by_identifier(db, data.identifier)
    if not await verify_password(data.password, user.password_hash if user else None):
        raise InvalidCredentials
    if user is None:
        raise InvalidCredentials
    user = await find_user(db, user.id, lock=True)
    if user is None or not user.can_access:
        raise InvalidCredentials
    session = issue_session(db, user, device)
    await enqueue(db, user.id, "security", f"login:{uuid4()}")
    await db.commit()
    return session


async def create_guest(
    db: AsyncSession, data: GuestInput, device: str | None = None
) -> tuple[RecoveredSession, str, datetime]:
    user = User(username=data.username, display_name=data.username)
    key = rotate_recovery_hash(user)
    try:
        async with db.begin():
            db.add(user)
            await db.flush()
            session, raw, expires = issue_session(db, user, device)
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) == "23505":
            raise RegistrationConflict from None
        raise
    return RecoveredSession(**session.model_dump(), recovery_key=key), raw, expires


def cookie_expiry(deadline: datetime, now: datetime) -> datetime:
    if deadline == GUEST_SESSION_NO_EXPIRY:
        return now + timedelta(days=GUEST_COOKIE_DAYS)
    return deadline


def issue_session(
    db: AsyncSession, user: User, device: str | None
) -> tuple[AuthSession, str, datetime]:
    raw = new_refresh_token()
    now = datetime.now(UTC)
    session_id = uuid4()
    expires = (
        now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        if user.email is not None
        else GUEST_SESSION_NO_EXPIRY
    )
    db.add(
        RefreshToken(
            user_id=user.id,
            session_id=session_id,
            token_hash=refresh_digest(raw),
            expires_at=expires,
            device_name=device,
        )
    )
    return session_response(user, session_id), raw, cookie_expiry(expires, now)


async def load_locked_session(
    db: AsyncSession, raw: str | None
) -> tuple[User, RefreshToken] | None:
    if raw is None or len(raw) != 43 or not raw.isascii():
        return None
    digest = refresh_digest(raw)
    owner_id = await find_token_owner(db, digest)
    if owner_id is None:
        return None
    user = await find_user(db, owner_id, lock=True)
    if user is None:
        return None
    token = await find_token(db, digest)
    return (user, token) if token else None


async def refresh(
    db: AsyncSession, raw: str | None
) -> tuple[AuthSession, str, datetime]:
    async with db.begin():
        session = await load_locked_session(db, raw)
        if session is None:
            raise InvalidSession
        user, token = session
        now = datetime.now(UTC)
        if token.expires_at != GUEST_SESSION_NO_EXPIRY and token.expires_at <= now:
            raise InvalidSession

        if token.revoked_at is not None or not user.can_access:
            await revoke_session(db, token.session_id, now)
        else:
            replacement = new_refresh_token()
            successor = RefreshToken(
                id=uuid4(),
                user_id=user.id,
                session_id=token.session_id,
                token_hash=refresh_digest(replacement),
                expires_at=GUEST_SESSION_NO_EXPIRY
                if user.email is None
                else token.expires_at,
                device_name=token.device_name,
            )
            db.add(successor)
            await db.flush()
            token.revoked_at = now
            token.replaced_by_id = successor.id
            return (
                session_response(user, token.session_id),
                replacement,
                cookie_expiry(successor.expires_at, now),
            )
    manager.revoke(user.id, {token.session_id})
    raise InvalidSession


async def logout(db: AsyncSession, raw: str | None) -> None:
    async with db.begin():
        session = await load_locked_session(db, raw)
        if session is not None:
            await revoke_session(db, session[1].session_id, datetime.now(UTC))
    if session is not None:
        manager.revoke(session[0].id, {session[1].session_id})


async def devices(
    db: AsyncSession, user_id: UUID, current: UUID
) -> list[DeviceSession]:
    return [
        DeviceSession(
            id=token.session_id,
            device_name=token.device_name,
            last_refreshed_at=token.created_at,
            current=token.session_id == current,
        )
        for token in await list_sessions(db, user_id)
    ]


async def revoke_devices(
    db: AsyncSession, user_id: UUID, current: UUID, *, target: UUID | None = None
) -> None:
    await find_user(db, user_id, lock=True)
    if not await active_session(db, user_id, current):
        raise InvalidSession
    sessions = await revoke_user_sessions(
        db, user_id, datetime.now(UTC), keep=current, target=target
    )
    await db.commit()
    manager.revoke(user_id, sessions)


async def rotate_pulse_id(db: AsyncSession, user_id: UUID, current: UUID) -> User:
    user = await find_user(db, user_id, lock=True)
    if user is None or not await active_session(db, user_id, current):
        raise InvalidSession
    user.pulse_id = new_pulse_id()
    await db.commit()
    await db.refresh(user)
    return user


def rotate_recovery_hash(user: User) -> str:
    key = "pr_" + new_refresh_token()
    user.recovery_hash = refresh_digest(key)
    return key


async def generate_recovery_key(
    db: AsyncSession, user_id: UUID, current: UUID, cookie: str | None
) -> str:
    session = await load_locked_session(db, cookie)
    if session is None:
        raise InvalidSession
    user, token = session
    if (
        user.id != user_id
        or user.email is not None
        or not user.can_access
        or token.session_id != current
        or token.revoked_at is not None
        or token.expires_at <= datetime.now(UTC)
    ):
        raise InvalidSession
    key = rotate_recovery_hash(user)
    await enqueue(db, user.id, "security", f"recovery-key:{uuid4()}")
    await db.commit()
    return key


async def recover(
    db: AsyncSession, key: str, device: str | None
) -> tuple[RecoveredSession, str, datetime]:
    digest = refresh_digest(key)
    async with db.begin():
        user_id = await db.scalar(select(User.id).where(User.recovery_hash == digest))
        user = await find_user(db, user_id, lock=True) if user_id else None
        if (
            user is None
            or user.email is not None
            or not user.can_access
            or not compare_digest(user.recovery_hash or "", digest)
        ):
            raise InvalidCredentials
        sessions = await revoke_user_sessions(db, user.id, datetime.now(UTC))
        recovery_key = rotate_recovery_hash(user)
        session, raw, expires = issue_session(db, user, device)
    manager.revoke(user.id, sessions)
    return (
        RecoveredSession(**session.model_dump(), recovery_key=recovery_key),
        raw,
        expires,
    )
