import asyncio
import json
import re
from base64 import urlsafe_b64decode, urlsafe_b64encode
from datetime import UTC, datetime, timedelta
from functools import lru_cache
from urllib.parse import urlsplit

import http_ece
import httpx
import jwt
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat

from app.core.config import settings
from app.models import PushSubscription

PATHS = {
    "fcm.googleapis.com": ("/fcm/send/",),
    "updates.push.services.mozilla.com": ("/wpush/v2/", "/wpush/v1/"),
    "web.push.apple.com": ("/",),
}


def validate_endpoint(endpoint: str) -> str:
    url = urlsplit(endpoint)
    host = url.netloc
    allowed_path = any(
        url.path.startswith(prefix)
        and re.fullmatch(r"[A-Za-z0-9_:.~-]{16,2048}", url.path[len(prefix) :])
        for prefix in PATHS.get(host, ())
    )
    if (
        not endpoint.startswith("https://")
        or not allowed_path
        or url.query
        or url.fragment
        or endpoint != f"https://{host}{url.path}"
    ):
        raise ValueError("Unsupported push endpoint")
    return endpoint


def encode(value: bytes) -> str:
    return urlsafe_b64encode(value).decode("ascii").rstrip("=")


def decode(value: str, size: int) -> bytes:
    if not re.fullmatch(r"[A-Za-z0-9_-]+", value):
        raise ValueError("Invalid Web Push key")
    raw = urlsafe_b64decode(value + "=" * (-len(value) % 4))
    if len(raw) != size or encode(raw) != value:
        raise ValueError("Invalid Web Push key")
    return raw


@lru_cache(maxsize=1)
def signing_key(secret: str) -> tuple[ec.EllipticCurvePrivateKey, str]:
    key = ec.derive_private_key(
        int.from_bytes(decode(secret, 32), "big"), ec.SECP256R1()
    )
    public = key.public_key().public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint
    )
    return key, encode(public)


def public_key() -> str | None:
    secret = settings.VAPID_PRIVATE_KEY
    subject = settings.VAPID_SUBJECT
    support_url = (
        settings.FRONTEND_ORIGIN.startswith("https://")
        and subject == f"{settings.FRONTEND_ORIGIN}/support"
    )
    if not secret or not (
        support_url or re.fullmatch(r"mailto:[^\s@]+@[^\s@]+", subject)
    ):
        return None
    try:
        return signing_key(secret.get_secret_value())[1]
    except ValueError:
        return None


async def send_push(
    client: httpx.AsyncClient, subscription: PushSubscription, payload, ttl, topic
):
    destination = validate_endpoint(subscription.endpoint)
    secret = settings.VAPID_PRIVATE_KEY
    if secret is None:
        raise ValueError("Web Push is unavailable")
    signing, public = signing_key(secret.get_secret_value())
    claims = {
        "aud": "https://" + urlsplit(destination).netloc,
        "exp": int((datetime.now(UTC) + timedelta(minutes=5)).timestamp()),
        "sub": settings.VAPID_SUBJECT,
    }
    token = jwt.encode(claims, signing, algorithm="ES256")
    body = http_ece.encrypt(
        json.dumps(payload, separators=(",", ":")).encode(),
        private_key=ec.generate_private_key(ec.SECP256R1()),
        dh=decode(subscription.p256dh, 65),
        auth_secret=decode(subscription.auth, 16),
        version="aes128gcm",
    )
    headers = {
        "Authorization": f"vapid t={token}, k={public}",
        "Content-Encoding": "aes128gcm",
        "Content-Type": "application/octet-stream",
        "TTL": str(ttl),
        "Topic": topic,
    }
    async with asyncio.timeout(10):
        async with client.stream(
            "POST",
            destination,
            content=body,
            headers=headers,
            follow_redirects=False,
        ) as response:
            return response.status_code, response.headers.get("Retry-After")
