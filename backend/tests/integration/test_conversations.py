import asyncio
from uuid import uuid4

import pytest

pytestmark = pytest.mark.asyncio
BASE = "/api/v1"


async def new_user(client, name=None):
    suffix = uuid4().hex[:16]
    data = {
        "username": f"chat_{suffix}",
        "email": f"chat_{suffix}@example.com",
        "display_name": name or f"Chat {suffix}",
        "password": "some strong password",
    }
    registered = await client.post(f"{BASE}/auth/register", json=data)
    assert registered.status_code == 201
    logged = await client.post(
        f"{BASE}/auth/login",
        json={"identifier": data["username"], "password": data["password"]},
    )
    assert logged.status_code == 200
    headers = {"Authorization": f"Bearer {logged.json()['access_token']}"}
    return registered.json(), headers


async def open_chat(client, peer, auth):
    return await client.post(
        f"{BASE}/conversations", headers=auth, json={"user_id": peer["id"]}
    )


async def test_direct_conversation_is_unique_under_concurrency(client):
    alice, alice_auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    other, other_auth = await new_user(client)
    pair = await asyncio.gather(
        open_chat(client, bob, alice_auth), open_chat(client, alice, bob_auth)
    )
    assert sorted(response.status_code for response in pair) == [200, 201]
    left, right = (response.json() for response in pair)
    assert left["id"] == right["id"]
    assert left["peer"]["id"] == bob["id"]
    assert right["peer"]["id"] == alice["id"]
    assert left["unread_count"] == 0 and left["last_message"] is None
    assert (await open_chat(client, alice, alice_auth)).status_code == 404

    path = f"{BASE}/conversations/{left['id']}"
    assert (await client.get(path, headers=other_auth)).status_code == 404
    assert (await client.get(f"{path}/messages", headers=other_auth)).status_code == 404
    outsider = await client.get(f"{BASE}/conversations", headers=other_auth)
    assert outsider.json() == {"items": [], "next_cursor": None}
    assert "@" not in left["peer"]["username"]

    response = await open_chat(client, other, alice_auth)
    assert response.status_code == 201
    first = await client.get(f"{BASE}/conversations?limit=1", headers=alice_auth)
    second = await client.get(
        f"{BASE}/conversations",
        headers=alice_auth,
        params={"after": first.json()["next_cursor"]},
    )
    assert first.json()["items"][0]["id"] != second.json()["items"][0]["id"]
    assert second.json()["next_cursor"] is None


async def test_directory_excludes_requester_and_private_fields(client):
    alice, auth = await new_user(client, "Directory Alpha")
    bob, _ = await new_user(client, "Directory Beta")
    response = await client.get(
        f"{BASE}/users/search", headers=auth, params={"q": bob["username"]}
    )
    assert response.status_code == 200
    people = response.json()
    assert len(people) == 1
    assert people[0]["id"] == bob["id"]
    assert set(people[0]) == {"id", "username", "display_name", "avatar_url"}
    own = await client.get(
        f"{BASE}/users/search", headers=auth, params={"q": alice["username"]}
    )
    assert own.json() == []
    wildcard = await client.get(
        f"{BASE}/users/search", headers=auth, params={"q": "%%"}
    )
    assert wildcard.json() == []
    assert (
        await client.get(f"{BASE}/users/search?q=x", headers=auth)
    ).status_code == 422
    assert (await client.get(f"{BASE}/users/search?q=test")).status_code == 401
