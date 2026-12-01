import asyncio
from datetime import UTC, datetime, timedelta
from http.cookies import SimpleCookie
from uuid import UUID, uuid4

import jwt
import pytest
from sqlalchemy import select, update

from app.core.config import settings
from app.core.security import refresh_digest, verify_password
from app.models import RefreshToken, User

AUTH = "/api/v1/auth"
COOKIE = "pulsechat_refresh"

pytestmark = pytest.mark.asyncio


async def create_account(client, signup):
    response = await client.post(f"{AUTH}/register", json=signup)
    assert response.status_code == 201
    return response.json()


async def sign_in(client, signup, field="username"):
    return await client.post(
        f"{AUTH}/login",
        json={"identifier": signup[field], "password": signup["password"]},
    )


def bearer(response):
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def set_cookie_value(response):
    cookie = SimpleCookie(response.headers["set-cookie"])
    return cookie[COOKIE].value


async def test_registration_and_hash(client, db_sessions, signup):
    user = await create_account(client, signup)
    assert user["username"] == signup["username"].lower()
    assert user["email"] == signup["email"].lower()
    assert user["display_name"] == signup["display_name"].strip()
    assert "password_hash" not in user
    async with db_sessions() as db:
        stored = await db.get(User, UUID(user["id"]))
        assert stored.password_hash.startswith("$argon2id$")
        assert await verify_password(signup["password"], stored.password_hash)


@pytest.mark.parametrize("duplicate", ["email", "username"])
async def test_duplicate_identifier(client, signup, duplicate):
    await create_account(client, signup)
    payload = {
        **signup,
        "email": f"{uuid4().hex}@example.com",
        "username": f"other_{uuid4().hex[:16]}",
    }
    payload[duplicate] = signup[duplicate].upper()
    assert (await client.post(f"{AUTH}/register", json=payload)).status_code == 409


async def test_parallel_registration(client, signup):
    responses = await asyncio.gather(
        client.post(f"{AUTH}/register", json=signup),
        client.post(f"{AUTH}/register", json=signup),
    )
    assert sorted(response.status_code for response in responses) == [201, 409]


async def test_invalid_registration(client, signup):
    response = await client.post(
        f"{AUTH}/register", json={**signup, "email": "bad", "password": "secret"}
    )
    assert response.status_code == 422
    assert "secret" not in response.text


@pytest.mark.parametrize("field", ["email", "username"])
async def test_login_and_me(client, signup, field):
    registered = await create_account(client, signup)
    session = await sign_in(client, signup, field)
    assert session.status_code == 200
    assert session.json()["user"] == registered
    assert session.json()["token_type"] == "bearer"
    cookie = session.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert "path=/api/v1/auth" in cookie
    response = await client.get(f"{AUTH}/me", headers=bearer(session))
    assert response.status_code == 200
    assert response.json() == registered
    assert response.headers["cache-control"] == "no-store"


async def test_wrong_password_and_disabled_account(client, db_sessions, signup):
    registered = await create_account(client, signup)
    wrong = await sign_in(client, {**signup, "password": "wrong password"})
    valid = await sign_in(client, signup)
    async with db_sessions.begin() as db:
        await db.execute(
            update(User)
            .where(User.id == UUID(registered["id"]))
            .values(is_active=False)
        )
    disabled = await sign_in(client, signup)
    assert wrong.status_code == disabled.status_code == 401
    assert wrong.json() == disabled.json() == {"detail": "Invalid credentials"}
    assert (await client.get(f"{AUTH}/me", headers=bearer(valid))).status_code == 401
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401


async def test_login_uses_same_email_canonicalization_as_registration(client, signup):
    signup["email"] = f"{signup['username']}@xn--bcher-kva.de"
    await create_account(client, signup)
    assert (await sign_in(client, signup, "email")).status_code == 200


async def test_https_cookie_and_expired_refresh(
    client, db_sessions, signup, monkeypatch
):
    origin = "https://pulsechat.example"
    monkeypatch.setattr(settings, "FRONTEND_ORIGIN", origin)
    client.headers["Origin"] = origin
    await create_account(client, signup)
    session = await sign_in(client, signup)
    assert session.status_code == 200
    assert SimpleCookie(session.headers["set-cookie"])[COOKIE]["secure"]
    raw = set_cookie_value(session)
    async with db_sessions.begin() as db:
        await db.execute(
            update(RefreshToken)
            .where(RefreshToken.token_hash == refresh_digest(raw))
            .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
        )
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401


async def test_invalid_or_expired_bearer(client):
    assert (await client.get(f"{AUTH}/me")).status_code == 401
    now = datetime.now(UTC)
    expired = jwt.encode(
        {
            "sub": str(uuid4()),
            "iat": now - timedelta(minutes=2),
            "exp": now - timedelta(minutes=1),
            "jti": str(uuid4()),
            "type": "access",
        },
        settings.JWT_SECRET_KEY.get_secret_value(),
        algorithm="HS256",
    )
    for token in ("invalid", expired):
        response = await client.get(
            f"{AUTH}/me", headers={"Authorization": f"Bearer {token}"}
        )
        assert response.status_code == 401


async def test_refresh_rotation_and_replay(client, db_sessions, signup):
    await create_account(client, signup)
    original = set_cookie_value(await sign_in(client, signup))
    rotated = await client.post(f"{AUTH}/refresh")
    assert rotated.status_code == 200
    replacement = set_cookie_value(rotated)
    assert refresh_digest(original) != refresh_digest(replacement)
    assert (await client.get(f"{AUTH}/me", headers=bearer(rotated))).status_code == 200

    async with db_sessions() as db:
        previous = await db.scalar(
            select(RefreshToken).where(
                RefreshToken.token_hash == refresh_digest(original)
            )
        )
        successor = await db.get(RefreshToken, previous.replaced_by_id)
        assert previous.revoked_at is not None
        assert successor.session_id == previous.session_id
        assert successor.expires_at == previous.expires_at
        assert successor.token_hash == refresh_digest(replacement)
        assert successor.revoked_at is None

    other_session = set_cookie_value(await sign_in(client, signup))
    replay = await client.post(
        f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={original}"}
    )
    assert replay.status_code == 401
    response = await client.post(
        f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={replacement}"}
    )
    assert response.status_code == 401
    response = await client.post(
        f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={other_session}"}
    )
    assert response.status_code == 200


async def test_simultaneous_refresh(client, signup):
    await create_account(client, signup)
    old_token = set_cookie_value(await sign_in(client, signup))
    responses = await asyncio.gather(
        *(
            client.post(f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={old_token}"})
            for _ in range(2)
        )
    )
    assert sorted(response.status_code for response in responses) == [200, 401]
    successor = next(response for response in responses if response.status_code == 200)
    raw = set_cookie_value(successor)
    assert (
        await client.post(f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={raw}"})
    ).status_code == 401


async def test_logout_revokes_session(client, signup):
    await create_account(client, signup)
    original = set_cookie_value(await sign_in(client, signup))
    response = await client.post(f"{AUTH}/logout")
    assert response.status_code == 204
    assert "max-age=0" in response.headers["set-cookie"].lower()
    assert (await client.post(f"{AUTH}/logout")).status_code == 204
    assert (await client.post(f"{AUTH}/refresh")).status_code == 401
    assert (
        await client.post(f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={original}"})
    ).status_code == 401


async def test_profile_allowlist(client, signup):
    await create_account(client, signup)
    headers = bearer(await sign_in(client, signup))
    response = await client.patch(
        "/api/v1/users/me",
        headers=headers,
        json={"display_name": " New Name ", "bio": " Hello "},
    )
    assert response.status_code == 200
    assert response.json()["display_name"] == "New Name"
    assert response.json()["bio"] == "Hello"
    assert "password_hash" not in response.json()
    assert (
        await client.patch("/api/v1/users/me", headers=headers, json={"bio": None})
    ).json()["bio"] is None
    for payload in ({"is_active": False}, {"display_name": None}, {"bio": "x\0"}):
        response = await client.patch("/api/v1/users/me", headers=headers, json=payload)
        assert response.status_code == 422
