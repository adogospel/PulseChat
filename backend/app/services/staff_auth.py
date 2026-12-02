import base64
import hmac
from datetime import UTC, datetime, timedelta
from time import time

from cryptography.fernet import Fernet, InvalidToken
from fastapi import HTTPException, Request
from sqlalchemy import delete, select
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.config import settings
from app.core.security import new_refresh_token, refresh_digest, verify_password
from app.middleware.rate_limit import AttemptLimit
from app.models import AuditEvent, StaffCredential, StaffSession, User
from app.services.abuse import budget

SESSION_SECONDS = 20 * 60
ip_limit = AttemptLimit(12, 300)
account_limit = AttemptLimit(25, 300)
credential_limit = AttemptLimit(5, 300)


def cookie_name() -> str:
    return (
        "__Host-pulsechat_staff"
        if settings.FRONTEND_ORIGIN.startswith("https://")
        else "pulsechat_staff"
    )


def cipher() -> Fernet:
    key = settings.STAFF_TOTP_KEY
    try:
        return Fernet(key.get_secret_value().encode() if key else b"")
    except ValueError:
        raise HTTPException(503, "Staff authentication unavailable") from None


def totp(seed: bytes, step: int) -> str:
    digest = hmac.digest(seed, step.to_bytes(8, "big"), "sha1")
    offset = digest[-1] & 15
    number = int.from_bytes(digest[offset : offset + 4], "big") & 0x7FFF_FFFF
    return f"{number % 1_000_000:06d}"


def seed_display(seed: bytes) -> str:
    return base64.b32encode(seed).decode().rstrip("=")


def accept_totp(credential: StaffCredential, code: str, codec: Fernet) -> bool:
    try:
        seed = codec.decrypt(credential.totp_ciphertext.encode())
    except InvalidToken:
        raise HTTPException(503, "Staff authentication unavailable") from None
    current = int(time()) // 30
    for step in (current, current - 1, current + 1):
        if (
            credential.last_totp_step is None or step > credential.last_totp_step
        ) and hmac.compare_digest(totp(seed, step), code):
            credential.last_totp_step = step
            return True
    return False


async def authenticate(db, request: Request, username: str, password: str, code: str):
    ip = request.client.host if request.client else "unknown"
    try:
        budget(ip_limit, ip)
        budget(credential_limit, f"{username}:{ip}")
        budget(account_limit, username)
    except HTTPException:
        # Allow one persisted event on the first blocked request in each window.
        if not blocked_events.consume(ip):
            db.add(AuditEvent(category="security", action="staff_login_throttled"))
            await db.commit()
        raise
    codec = cipher()
    row = (
        await db.execute(
            select(User, StaffCredential)
            .join(StaffCredential, StaffCredential.user_id == User.id)
            .where(
                User.username == username,
                User.role.in_(("moderator", "admin")),
                User.email.is_not(None),
            )
            .with_for_update()
        )
    ).one_or_none()
    user, credential = row if row else (None, None)
    password_ok = await verify_password(
        password, credential.password_hash if credential else None
    )
    if not (
        user
        and user.can_access
        and password_ok
        and accept_totp(credential, code, codec)
    ):
        db.add(AuditEvent(category="security", action="staff_login_denied"))
        await db.commit()
        raise HTTPException(401, "Invalid staff credentials")
    raw = new_refresh_token()
    now = datetime.now(UTC)
    await db.execute(delete(StaffSession).where(StaffSession.user_id == user.id))
    db.add(
        StaffSession(
            digest=refresh_digest(raw),
            user_id=user.id,
            expires_at=now + timedelta(seconds=SESSION_SECONDS),
        )
    )
    db.add(AuditEvent(category="security", action="staff_login", actor_id=user.id))
    await db.commit()
    return user, raw


blocked_events = AttemptLimit(1, 300)


async def session_user(db: AsyncSession, raw: str | None) -> User | None:
    if not raw or len(raw) != 43 or not raw.isascii():
        return None
    return await db.scalar(
        select(User)
        .join(StaffSession, StaffSession.user_id == User.id)
        .join(StaffCredential, StaffCredential.user_id == User.id)
        .where(
            StaffSession.digest == refresh_digest(raw),
            StaffSession.expires_at > datetime.now(UTC),
            User.can_access,
            User.email.is_not(None),
            User.role.in_(("moderator", "admin")),
        )
    )


async def sign_out(db: AsyncSession, user: User, raw: str) -> None:
    await db.execute(
        delete(StaffSession).where(StaffSession.digest == refresh_digest(raw))
    )
    db.add(AuditEvent(category="security", action="staff_logout", actor_id=user.id))
    await db.commit()
