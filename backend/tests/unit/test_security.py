from datetime import UTC, datetime, timedelta
from uuid import uuid4

import jwt
import pytest
from httpx import ASGITransport, AsyncClient

from app.core.config import settings
from app.core.security import (
    access_token_subject,
    create_access_token,
    hash_password,
    new_refresh_token,
    refresh_digest,
    verify_password,
)
from app.main import app
from app.middleware.rate_limit import register_limit


@pytest.mark.asyncio
async def test_argon2_preserves_password_whitespace():
    password = " example password "
    digest = await hash_password(password)
    assert digest.startswith("$argon2id$")
    assert await verify_password(password, digest)
    assert not await verify_password(password.strip(), digest)
    assert not await verify_password(password, None)


def test_refresh_entropy_and_digest():
    raw = new_refresh_token()
    assert len(raw) == 43
    assert raw != new_refresh_token()
    assert len(refresh_digest(raw)) == 64
    assert refresh_digest(raw) != raw


def test_access_token():
    subject = uuid4()
    assert access_token_subject(create_access_token(subject)) == subject
    assert access_token_subject("invalid") is None


@pytest.mark.parametrize(
    "case", ["expired", "type", "algorithm", "missing", "subject", "session"]
)
def test_rejects_invalid_claims(case):
    now = datetime.now(UTC)
    claims = {
        "sub": str(uuid4()),
        "sid": str(uuid4()),
        "iat": now - timedelta(minutes=2),
        "exp": now + timedelta(minutes=1),
        "jti": str(uuid4()),
        "type": "access",
    }
    algorithm = "HS256"
    match case:
        case "expired":
            claims["exp"] = now - timedelta(minutes=1)
        case "type":
            claims["type"] = "refresh"
        case "algorithm":
            algorithm = "HS384"
        case "missing":
            del claims["jti"]
        case "subject":
            claims["sub"] = "not-a-uuid"
        case "session":
            del claims["sid"]
    token = jwt.encode(
        claims, settings.JWT_SECRET_KEY.get_secret_value(), algorithm=algorithm
    )
    assert access_token_subject(token) is None


@pytest.mark.asyncio
async def test_csrf_rate_limit_and_redacted_validation():
    register_limit.attempts.clear()
    async with AsyncClient(
        transport=ASGITransport(app=app), base_url="http://test"
    ) as client:
        for origin in (None, "https://other.example"):
            headers = {"Origin": origin} if origin else {}
            for path in ("login", "register", "refresh", "logout"):
                response = await client.post(f"/api/v1/auth/{path}", headers=headers)
                assert response.status_code == 403
        headers = {"Origin": settings.FRONTEND_ORIGIN}
        for _ in range(register_limit.limit):
            response = await client.post(
                "/api/v1/auth/register", headers=headers, json={"password": "secret"}
            )
            assert response.status_code == 422
            assert "secret" not in response.text
        response = await client.post("/api/v1/auth/register", headers=headers, json={})
        assert response.status_code == 429
        assert response.headers["retry-after"] == "60"
