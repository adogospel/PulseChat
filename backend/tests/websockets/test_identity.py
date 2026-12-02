import asyncio
from uuid import UUID, uuid4

import pytest

from app.core.security import refresh_digest
from app.models import User
from tests.integration.test_auth import AUTH, COOKIE, bearer, create_account, sign_in

pytestmark = pytest.mark.asyncio


async def test_pulseid_and_recovery_rotate_and_preserve_identity(
    client, db_sessions, signup, sockets, ticket_for
):
    password_user = await create_account(client, signup)
    password = await sign_in(client, signup)
    guest = await client.post(
        f"{AUTH}/guest", json={"username": "p_" + uuid4().hex[:20]}
    )
    assert guest.status_code == 201
    data = guest.json()
    user = data["user"]
    key = data["recovery_key"]
    assert key.startswith("pr_") and len(key) == 46
    assert guest.headers["cache-control"] == "no-store"
    async with db_sessions() as db:
        stored = await db.get(User, UUID(user["id"]))
        assert stored.recovery_hash == refresh_digest(key)
        assert stored.pulse_id != password_user["pulse_id"]

    async def search(pulse_id: str):
        result = await client.get(
            "/api/v1/users/search", params={"q": pulse_id}, headers=bearer(password)
        )
        assert result.status_code == 200
        return result.json()

    assert [item["id"] for item in await search(user["pulse_id"].upper())] == [
        user["id"]
    ]
    denied = await client.post(
        f"{AUTH}/pulse-id/rotate",
        headers={**bearer(guest), "Origin": "https://outside.example"},
    )
    assert denied.status_code == 403
    rotated = await client.post(f"{AUTH}/pulse-id/rotate", headers=bearer(guest))
    assert rotated.status_code == 200
    assert rotated.json()["id"] == user["id"]
    assert rotated.json()["pulse_id"] != user["pulse_id"]
    assert await search(user["pulse_id"]) == []
    assert await search(rotated.json()["pulse_id"])

    old_cookie = client.cookies.get(COOKIE)
    pending_ticket = await ticket_for(bearer(guest))
    async with sockets(await ticket_for(bearer(guest))) as ws:
        client.cookies.clear()
        attempts = await asyncio.gather(
            *(client.post(f"{AUTH}/recover", json={"key": key}) for _ in range(2))
        )
        assert sorted(response.status_code for response in attempts) == [200, 401]
        recovered = next(
            response for response in attempts if response.status_code == 200
        )
        assert recovered.json()["user"]["id"] == user["id"]
        assert recovered.json()["recovery_key"] != key
        async with asyncio.timeout(3):
            assert (await ws.outgoing.get()) == {
                "type": "websocket.close",
                "code": 4401,
                "reason": "",
            }
    async with sockets(pending_ticket, expected=False):
        pass
    assert (await client.get(f"{AUTH}/me", headers=bearer(guest))).status_code == 401
    assert (
        await client.get(f"{AUTH}/me", headers=bearer(recovered))
    ).status_code == 200
    assert (
        await client.post(
            f"{AUTH}/refresh", headers={"Cookie": f"{COOKIE}={old_cookie}"}
        )
    ).status_code == 401
    regenerated = await client.post(f"{AUTH}/recovery-key", headers=bearer(recovered))
    assert regenerated.status_code == 200
    assert regenerated.json()["key"] != recovered.json()["recovery_key"]
    assert (
        await client.post(
            f"{AUTH}/recover", json={"key": recovered.json()["recovery_key"]}
        )
    ).status_code == 401


async def test_selective_revocation_keeps_current_device(client, signup):
    await create_account(client, signup)
    first = await sign_in(client, signup)
    second = await sign_in(client, signup)
    current = await sign_in(client, signup)
    listing = await client.get(f"{AUTH}/sessions", headers=bearer(current))
    assert listing.status_code == 200
    assert len(listing.json()) == 3
    assert sum(item["current"] for item in listing.json()) == 1
    remote_id = next(item["id"] for item in listing.json() if not item["current"])
    assert (
        await client.post(
            f"{AUTH}/sessions/{remote_id}/revoke", headers=bearer(current)
        )
    ).status_code == 204
    statuses = [
        (await client.get(f"{AUTH}/me", headers=bearer(device))).status_code
        for device in (first, second)
    ]
    assert sorted(statuses) == [200, 401]
    assert (
        await client.post(f"{AUTH}/sessions/revoke-others", headers=bearer(current))
    ).status_code == 204
    assert (await client.get(f"{AUTH}/me", headers=bearer(first))).status_code == 401
    assert (await client.get(f"{AUTH}/me", headers=bearer(second))).status_code == 401
    assert (await client.get(f"{AUTH}/me", headers=bearer(current))).status_code == 200


async def test_recovery_hides_invalid_keys_and_limits_attempts(client):
    key = "pr_" + "x" * 43
    response = await client.post(
        f"{AUTH}/recover",
        json={"key": key},
        headers={"Origin": "https://outside.example"},
    )
    assert response.status_code == 403
    for _ in range(5):
        response = await client.post(f"{AUTH}/recover", json={"key": key})
        assert response.status_code == 401
        assert key not in response.text
    response = await client.post(f"{AUTH}/recover", json={"key": key})
    assert response.status_code == 429
    assert 1 <= int(response.headers["retry-after"]) <= 60
