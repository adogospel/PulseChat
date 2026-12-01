import hashlib
import secrets
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import jwt
from anyio import CapacityLimiter, to_thread
from pwdlib import PasswordHash

from app.core.config import settings

password_hasher = PasswordHash.recommended()
_dummy_hash = password_hasher.hash(secrets.token_urlsafe(32))
_argon_workers = CapacityLimiter(4)


async def hash_password(password: str) -> str:
    return await to_thread.run_sync(
        password_hasher.hash, password, limiter=_argon_workers
    )


async def verify_password(password: str, password_hash: str | None) -> bool:
    verified = await to_thread.run_sync(
        password_hasher.verify,
        password,
        password_hash or _dummy_hash,
        limiter=_argon_workers,
    )
    return password_hash is not None and verified


def create_access_token(user_id: UUID) -> str:
    now = datetime.now(UTC)
    return jwt.encode(
        {
            "sub": str(user_id),
            "iat": now,
            "exp": now + timedelta(minutes=settings.ACCESS_TOKEN_EXPIRE_MINUTES),
            "jti": str(uuid4()),
            "type": "access",
        },
        settings.JWT_SECRET_KEY.get_secret_value(),
        algorithm="HS256",
    )


def access_token_identity(token: str) -> tuple[UUID, datetime] | None:
    try:
        claims = jwt.decode(
            token,
            settings.JWT_SECRET_KEY.get_secret_value(),
            algorithms=["HS256"],
            options={"require": ["sub", "exp", "iat", "jti", "type"]},
        )
        if claims["type"] == "access":
            return UUID(claims["sub"]), datetime.fromtimestamp(claims["exp"], UTC)
    except (jwt.InvalidTokenError, ValueError, TypeError, OverflowError, OSError):
        pass
    return None


def access_token_subject(token: str) -> UUID | None:
    identity = access_token_identity(token)
    return identity[0] if identity else None


def new_refresh_token() -> str:
    return secrets.token_urlsafe(32)


def refresh_digest(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()
