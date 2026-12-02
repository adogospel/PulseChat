import asyncio
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from uuid import UUID, uuid4

import pytest

from app.models import PulseLink, User
from app.services.pulse_links import link_digest
from tests.integration.test_conversations import BASE, new_user

pytestmark = pytest.mark.asyncio
LINKS = f"{BASE}/pulse-links"
SAFETY = f"{BASE}/safety"


async def guest(client):
    response = await client.post(
        f"{BASE}/auth/guest", json={"username": f"guest_{uuid4().hex[:16]}"}
    )
    assert response.status_code == 201, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


async def preview(client, token, kind="invite"):
    response = await client.post(
        f"{LINKS}/public-preview", json={"kind": kind, "token": token}
    )
    assert response.status_code == 200, response.text
    assert response.headers["cache-control"] == "no-store"
    return response.json()


async def invite(client, owner):
    response = await client.post(
        LINKS,
        headers=owner,
        json={"terms": {"mode": "permanent"}, "expires_in_minutes": 15},
    )
    assert response.status_code == 201, response.text
    return response.json()


async def contact(client, owner):
    response = await client.post(f"{LINKS}/contact", headers=owner, json={})
    assert response.status_code == 201, response.text
    return response.json()


async def request(client, headers, code):
    return await client.post(
        f"{LINKS}/contact/request",
        headers=headers,
        json={"token": code, "introduction": "Hi from a PulseLink."},
    )


async def test_contact_link_is_reusable_revocable_and_independent_of_pulse_id(client):
    owner, owner_auth = await new_user(client)
    first, second = await asyncio.gather(guest(client), guest(client))
    link, other = await asyncio.gather(
        contact(client, owner_auth), contact(client, owner_auth)
    )
    assert link == other
    code = link["code"]
    assert (await preview(client, code, "contact")) == {
        "status": "active",
        "sender": None,
        "terms": None,
    }
    assert (await preview(client, code))["status"] == "invalid"
    rotated = await client.post(f"{BASE}/auth/pulse-id/rotate", headers=owner_auth)
    assert rotated.status_code == 200, rotated.text
    assert rotated.json()["pulse_id"] != owner["pulse_id"]
    assert (await client.get(f"{LINKS}/contact", headers=owner_auth)).json() == link

    for recipient in (first, second):
        response = await request(client, recipient, code)
        assert response.status_code == 201, response.text
        assert response.json()["state"] == "pending"
        assert response.json()["conversation_id"] is None
    assert (await request(client, first, code)).status_code == 409
    inbox = (await client.get(f"{SAFETY}/requests", headers=owner_auth)).json()
    assert len(inbox) == 2 and all(item["incoming"] for item in inbox)
    accepted = await client.post(
        f"{SAFETY}/requests/{inbox[0]['id']}/accept", headers=owner_auth
    )
    assert accepted.status_code == 200 and accepted.json()["conversation_id"]

    revoke = f"{LINKS}/{link['id']}/revoke"
    assert (await client.post(revoke, headers=second)).status_code == 404
    assert (await client.post(revoke, headers=owner_auth)).status_code == 204
    assert (await preview(client, code, "contact"))["status"] == "revoked"
    assert (await request(client, first, code)).status_code == 404
    assert (await contact(client, owner_auth))["code"] != code


async def test_public_preview_and_atomic_invitation_redemption(client, db_sessions):
    owner, owner_auth = await new_user(client)
    async with db_sessions.begin() as db:
        (await db.get(User, UUID(owner["id"]))).visibility = "public"
    created = await invite(client, owner_auth)
    token = created["token"]
    assert (
        datetime.fromisoformat(created["expires_at"])
        - datetime.fromisoformat(created["created_at"])
    ) == timedelta(minutes=15)
    assert (await client.get(f"{LINKS}/public-preview")).status_code == 405
    assert (await preview(client, token))["sender"] == {
        "display_name": owner["display_name"],
        "username": owner["username"],
    }
    async with db_sessions() as db:
        row = await db.get(PulseLink, UUID(created["id"]))
        assert row.used_at is None and row.public_code is None
        assert row.digest == link_digest(token)
    first, second = await asyncio.gather(guest(client), guest(client))
    results = await asyncio.gather(
        client.post(f"{LINKS}/accept", headers=first, json={"token": token}),
        client.post(f"{LINKS}/accept", headers=second, json={"token": token}),
    )
    assert sorted(result.status_code for result in results) == [201, 404]
    assert (await preview(client, token))["status"] == "consumed"

    expired = await invite(client, owner_auth)
    async with db_sessions.begin() as db:
        row = await db.get(PulseLink, UUID(expired["id"]))
        row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    assert (await preview(client, expired["token"]))["status"] == "expired"
    assert (
        await client.post(
            f"{LINKS}/accept", headers=first, json={"token": expired["token"]}
        )
    ).status_code == 404
    revoked = await invite(client, owner_auth)
    assert (
        await client.post(f"{LINKS}/{revoked['id']}/revoke", headers=owner_auth)
    ).status_code == 204
    assert (await preview(client, revoked["token"]))["status"] == "revoked"
    assert (await preview(client, token_urlsafe(32)))["status"] == "invalid"


async def test_link_actions_respect_blocks_privacy_and_suspension(client, db_sessions):
    owner, owner_auth = await new_user(client)
    blocked, blocked_auth = await new_user(client)
    recipient = await guest(client)
    invitation = await invite(client, owner_auth)
    token = invitation["token"]
    code = (await contact(client, owner_auth))["code"]
    response = await client.post(f"{SAFETY}/blocks/{blocked['id']}", headers=owner_auth)
    assert response.status_code == 204, response.text
    blocked_preview = await client.post(
        f"{LINKS}/public-preview",
        headers=blocked_auth,
        json={"kind": "contact", "token": code},
    )
    assert blocked_preview.json() == {
        "status": "invalid",
        "sender": None,
        "terms": None,
    }
    assert (await request(client, blocked_auth, code)).status_code == 404
    assert (
        await client.post(
            f"{LINKS}/accept", headers=blocked_auth, json={"token": token}
        )
    ).status_code == 404

    async with db_sessions.begin() as db:
        row = await db.get(User, UUID(owner["id"]))
        row.allow_requests = False
    assert (await request(client, recipient, code)).status_code == 404
    assert (await preview(client, code, "contact"))["status"] == "invalid"
    async with db_sessions.begin() as db:
        row = await db.get(User, UUID(owner["id"]))
        row.allow_requests = True
        row.visibility = "invisible"
    assert (await preview(client, token))["status"] == "invalid"
    assert (await request(client, recipient, code)).status_code == 404
    assert (
        await client.post(f"{LINKS}/accept", headers=recipient, json={"token": token})
    ).status_code == 404
    async with db_sessions.begin() as db:
        row = await db.get(User, UUID(owner["id"]))
        row.visibility = "public"
        row.access_suspended_until = datetime.now(UTC) + timedelta(minutes=5)
    assert (await preview(client, token))["status"] == "invalid"
    assert (await request(client, recipient, code)).status_code == 404
    assert (
        await client.post(f"{LINKS}/accept", headers=recipient, json={"token": token})
    ).status_code == 404
    async with db_sessions() as db:
        assert (await db.get(PulseLink, UUID(invitation["id"]))).used_at is None


async def test_public_preview_is_origin_and_rate_limited(client):
    body = {"kind": "contact", "token": token_urlsafe(32)}
    endpoint = f"{LINKS}/public-preview"
    assert (
        await client.post(
            endpoint, json=body, headers={"Origin": "https://elsewhere.test"}
        )
    ).status_code == 403
    for _ in range(30):
        assert (await client.post(endpoint, json=body)).status_code == 200
    blocked = await client.post(endpoint, json=body)
    assert blocked.status_code == 429 and int(blocked.headers["retry-after"]) > 0
