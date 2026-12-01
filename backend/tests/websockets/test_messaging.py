import asyncio
from uuid import uuid4

import pytest

from tests.integration.test_conversations import BASE, new_user, open_chat

pytestmark = pytest.mark.asyncio


def draft(chat, content="hello") -> dict:
    return {
        "conversation_id": chat,
        "content": content,
        "client_message_id": str(uuid4()),
    }


async def test_ticket_authentication_and_event_permissions(client, sockets, ticket_for):
    alice, auth = await new_user(client)
    bob, _ = await new_user(client)
    _, other_auth = await new_user(client)
    chat = (await open_chat(client, bob, auth)).json()["id"]
    assert (await client.post(f"{BASE}/auth/ws-ticket")).status_code == 401
    assert (
        await client.post(
            f"{BASE}/auth/ws-ticket",
            headers={
                **auth,
                "Origin": "https://wrong.example",
            },
        )
    ).status_code == 403
    raw = await ticket_for(auth)
    async with sockets(raw, origin="https://wrong.example", expected=False):
        pass
    async with sockets(raw) as ws:
        correlated = await ws.send("ping", {})
        assert await ws.receive("pong", correlated) == {}
        await ws.send("message.send", {**draft(chat), "sender_id": alice["id"]})
        assert (await ws.receive("error"))["code"] == "invalid_event"
        await ws.send("message.send", draft(chat, "x" * 4001))
        assert (await ws.receive("error"))["code"] == "invalid_event"
    async with sockets(raw, expected=False):
        pass

    async with sockets(await ticket_for(other_auth)) as outsider:
        for kind, payload in (
            ("message.send", draft(chat)),
            ("typing.start", {"conversation_id": chat}),
            ("message.read", {"conversation_id": chat, "message_id": "1"}),
        ):
            request = await outsider.send(kind, payload)
            assert (await outsider.receive("error", request))[
                "code"
            ] == "conversation_not_found"


async def test_durable_exchange_idempotency_and_concurrent_order(
    client, sockets, ticket_for
):
    _, alice_auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    chat = (await open_chat(client, bob, alice_auth)).json()["id"]
    path = f"{BASE}/conversations/{chat}/messages"

    async with (
        sockets(await ticket_for(alice_auth)) as first,
        sockets(await ticket_for(alice_auth)) as second,
        sockets(await ticket_for(bob_auth)) as peer,
    ):
        shared = draft(chat)
        requests = await asyncio.gather(
            first.send("message.send", shared), second.send("message.send", shared)
        )
        acks = await asyncio.gather(
            first.receive("message.ack", requests[0]),
            second.receive("message.ack", requests[1]),
        )
        assert acks[0] == acks[1]
        stored = acks[0]["message"]
        assert isinstance(stored["id"], str)
        assert (await client.get(path, headers=bob_auth)).json()["items"] == [stored]
        assert (await peer.receive("message.new"))["message"] == stored
        with pytest.raises(TimeoutError):
            await peer.receive("message.new", timeout=0.15)

        conflicting = await first.send("message.send", {**shared, "content": "changed"})
        assert (await first.receive("error", conflicting))[
            "code"
        ] == "idempotency_conflict"

        req1, req2 = await asyncio.gather(
            first.send("message.send", draft(chat, "one")),
            second.send("message.send", draft(chat, "two")),
        )
        await asyncio.gather(
            first.receive("message.ack", req1), second.receive("message.ack", req2)
        )
        new = [(await peer.receive("message.new"))["message"] for _ in range(2)]
        assert int(stored["id"]) < int(new[0]["id"]) < int(new[1]["id"])
        assert {item["content"] for item in new} == {"one", "two"}

    latest = (await client.get(path, headers=bob_auth, params={"limit": 2})).json()
    assert [item["id"] for item in latest["items"]] == [new[1]["id"], new[0]["id"]]
    older = (
        await client.get(
            path, headers=bob_auth, params={"before": latest["next_cursor"]}
        )
    ).json()
    assert older == {"items": [stored], "next_cursor": None}
    after = (
        await client.get(
            path, headers=bob_auth, params={"after": stored["id"], "limit": 1}
        )
    ).json()
    assert after == {"items": [new[0]], "next_cursor": new[0]["id"]}
    assert (await client.get(path, headers=bob_auth, params={"after": "0"})).json()[
        "items"
    ] == [stored, *new]
    for invalid in (
        {"before": "0"},
        {"after": str(2**63)},
        {"after": "1", "before": "2"},
    ):
        assert (
            await client.get(path, headers=bob_auth, params=invalid)
        ).status_code == 422


async def test_read_cursor_is_monotone_and_unread_is_authoritative(
    client, sockets, ticket_for
):
    alice, alice_auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    chat = (await open_chat(client, bob, alice_auth)).json()["id"]
    endpoint = f"{BASE}/conversations/{chat}"
    async with (
        sockets(await ticket_for(alice_auth)) as sender,
        sockets(await ticket_for(bob_auth)) as reader,
    ):
        ids = []
        for text in ("first", "second"):
            request = await sender.send("message.send", draft(chat, text))
            ids.append((await sender.receive("message.ack", request))["message"]["id"])
        assert (await client.get(endpoint, headers=bob_auth)).json()[
            "unread_count"
        ] == 2
        first = await reader.send(
            "message.read", {"conversation_id": chat, "message_id": ids[0]}
        )
        assert (await reader.receive("message.read", first))["message_id"] == ids[0]
        assert (await client.get(endpoint, headers=bob_auth)).json()[
            "unread_count"
        ] == 1
        second = await reader.send(
            "message.read", {"conversation_id": chat, "message_id": ids[1]}
        )
        assert (await reader.receive("message.read", second))["message_id"] == ids[1]
        assert (await sender.receive("message.read"))["user_id"] == bob["id"]
        summary = (await client.get(endpoint, headers=bob_auth)).json()
        assert (
            summary["unread_count"] == 0 and summary["last_read_message_id"] == ids[1]
        )
        sender_summary = (await client.get(endpoint, headers=alice_auth)).json()
        assert sender_summary["peer_last_read_message_id"] == ids[1]
        older = await reader.send(
            "message.read", {"conversation_id": chat, "message_id": ids[0]}
        )
        assert (await reader.receive("message.read", older))["message_id"] == ids[1]
        invalid = await reader.send(
            "message.read", {"conversation_id": chat, "message_id": str(2**63 - 1)}
        )
        assert (await reader.receive("error", invalid))["code"] == "invalid_read_cursor"
        assert sender_summary["peer"]["id"] != alice["id"]
