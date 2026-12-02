import hashlib
from collections import OrderedDict
from datetime import UTC, datetime
from time import monotonic
from urllib.parse import urlsplit

import httpx
from fastapi import HTTPException

from app.core.config import settings

_used: OrderedDict[str, float] = OrderedDict()


def challenge_required() -> bool:
    local = settings.ENVIRONMENT == "development"
    return not (local and settings.TURNSTILE_MODE == "development")


async def verify_challenge(token: str | None, action: str) -> None:
    if not challenge_required():
        return
    secret = settings.TURNSTILE_SECRET_KEY
    if (
        secret is None
        or not secret.get_secret_value()
        or not settings.TURNSTILE_SITE_KEY
    ):
        raise HTTPException(503, "Human verification unavailable")
    if not token:
        raise HTTPException(403, "Human verification required")
    now = monotonic()
    while _used and next(iter(_used.values())) <= now:
        _used.popitem(last=False)
    key = hashlib.sha256(token.encode()).hexdigest()
    if key in _used:
        raise HTTPException(403, "Human verification already used")
    if len(_used) >= 4096:
        raise HTTPException(503, "Human verification temporarily busy")
    _used[key] = now + 300
    try:
        async with httpx.AsyncClient(timeout=5, trust_env=False) as client:
            response = await client.post(
                "https://challenges.cloudflare.com/turnstile/v0/siteverify",
                json={"secret": secret.get_secret_value(), "response": token},
            )
            response.raise_for_status()
            result = response.json()
    except (httpx.HTTPError, ValueError):
        raise HTTPException(503, "Human verification unavailable") from None
    hostname = (
        settings.TURNSTILE_HOSTNAME or urlsplit(settings.FRONTEND_ORIGIN).hostname
    )
    if (
        not isinstance(result, dict)
        or result.get("success") is not True
        or result.get("hostname") != hostname
        or result.get("action") != action
    ):
        raise HTTPException(403, "Human verification rejected")
    try:
        age = (
            datetime.now(UTC) - datetime.fromisoformat(result.get("challenge_ts", ""))
        ).total_seconds()
    except (ValueError, TypeError):
        raise HTTPException(403, "Invalid challenge timestamp") from None
    if not -15 <= age <= 300:
        raise HTTPException(403, "Human verification expired")
