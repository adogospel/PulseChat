from datetime import UTC, datetime, timedelta
from uuid import uuid4

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.exceptions import InvalidCredentials, InvalidSession, RegistrationConflict
from app.core.security import (
    create_access_token,
    hash_password,
    new_refresh_token,
    refresh_digest,
    verify_password,
)
from app.models import RefreshToken, User
from app.repositories.token_repository import (
    find_token,
    find_token_owner,
    revoke_session,
)
from app.repositories.user_repository import find_by_identifier, find_user
from app.schemas.auth import AuthSession, GuestInput, LoginInput, RegisterInput
from app.schemas.user import PublicUser

GUEST_COOKIE_DAYS = 365
# A sentinel keeps the column compatible with earlier deployments and SQL range filters.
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


def session_response(user: User) -> AuthSession:
    return AuthSession(
        access_token=create_access_token(user.id), user=PublicUser.model_validate(user)
    )


async def login(
    db: AsyncSession, data: LoginInput
) -> tuple[AuthSession, str, datetime]:
    user = await find_by_identifier(db, data.identifier)
    if not await verify_password(data.password, user.password_hash if user else None):
        raise InvalidCredentials
    if user is None or not user.is_active:
        raise InvalidCredentials
    session = issue_session(db, user)
    await db.commit()
    return session


async def create_guest(
    db: AsyncSession, data: GuestInput
) -> tuple[AuthSession, str, datetime]:
    user = User(username=data.username, display_name=data.username)
    try:
        async with db.begin():
            db.add(user)
            await db.flush()
            session = issue_session(db, user)
    except IntegrityError as error:
        if getattr(error.orig, "sqlstate", None) == "23505":
            raise RegistrationConflict from None
        raise
    return session


def issue_session(db: AsyncSession, user: User) -> tuple[AuthSession, str, datetime]:
    raw = new_refresh_token()
    now = datetime.now(UTC)
    expires = (
        now + timedelta(days=settings.REFRESH_TOKEN_EXPIRE_DAYS)
        if user.email is not None
        else GUEST_SESSION_NO_EXPIRY
    )
    db.add(
        RefreshToken(
            user_id=user.id,
            session_id=uuid4(),
            token_hash=refresh_digest(raw),
            expires_at=expires,
        )
    )
    return session_response(user), raw, cookie_expiry(expires, now)


def cookie_expiry(deadline: datetime, now: datetime) -> datetime:
    if deadline == GUEST_SESSION_NO_EXPIRY:
        return now + timedelta(days=GUEST_COOKIE_DAYS)
    return deadline


async def load_locked_session(
    db: AsyncSession, raw: str | None
) -> tuple[User, RefreshToken] | None:
    if raw is None or len(raw) != 43 or not raw.isascii():
        return None
    digest = refresh_digest(raw)
    owner_id = await find_token_owner(db, digest)
    if owner_id is None:
        return None
    # Both rotation and logout lock the owner before reading the chain state.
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

        if token.revoked_at is not None or not user.is_active:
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
            )
            db.add(successor)
            await db.flush()
            token.revoked_at = now
            token.replaced_by_id = successor.id
            return (
                session_response(user),
                replacement,
                cookie_expiry(successor.expires_at, now),
            )

    # Commit family revocation even when the response is an authentication error.
    raise InvalidSession


async def logout(db: AsyncSession, raw: str | None) -> None:
    async with db.begin():
        session = await load_locked_session(db, raw)
        if session is not None:
            await revoke_session(db, session[1].session_id, datetime.now(UTC))
