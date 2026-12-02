import asyncio
from datetime import UTC, datetime, timedelta
from uuid import UUID

import pytest
from sqlalchemy import func, select, update

from app.models import Conversation, Message, Report
from app.services.conversation_lifecycle import sweep_one
from tests.integration.test_conversations import BASE, new_user, open_chat
from tests.websockets.test_messaging import draft

pytestmark = pytest.mark.asyncio
CONVERSATIONS = f"{BASE}/conversations"
LINKS = f"{BASE}/pulse-links"
REQUESTS = f"{BASE}/safety/requests"


async def send(ws, id, body, reply=None):
    payload = draft(id, body)
    if reply:
        payload["reply_to_id"] = reply
    event = await ws.send("message.send", payload)
    return (await ws.receive("message.ack", event))["message"]


async def test_expiration_hides_before_sweep_and_preserves_evidence(
    client,
    db_sessions,
    sockets,
    ticket_for,
):
    _, alice = await new_user(client)
    bob, bob_auth = await new_user(client)
    _, stranger = await new_user(client)
    result = await client.post(
        REQUESTS,
        headers=alice,
        json={
            "user_id": bob["id"],
            "introduction": "Proposed ephemeral chat",
            "terms": {"mode": "ephemeral", "seconds": 900},
        },
    )
    assert result.status_code == 201, result.text
    request_id = result.json()["id"]
    assert (
        await client.post(f"{REQUESTS}/{request_id}/accept", headers=alice)
    ).status_code == 403
    accepted = await client.post(f"{REQUESTS}/{request_id}/accept", headers=bob_auth)
    assert accepted.status_code == 200, accepted.text
    chat = accepted.json()["conversation_id"]
    summary = (await client.get(f"{CONVERSATIONS}/{chat}", headers=alice)).json()
    span = datetime.fromisoformat(summary["expires_at"]) - datetime.fromisoformat(
        summary["server_time"]
    )
    assert (
        summary["retention_mode"] == "ephemeral" and 895 <= span.total_seconds() <= 900
    )
    assert (
        await client.get(f"{CONVERSATIONS}/{chat}/retention-offer", headers=stranger)
    ).status_code == 404

    async with (
        sockets(await ticket_for(alice)) as sender,
        sockets(await ticket_for(bob_auth)) as recipient,
    ):
        message = await send(sender, chat, "Selected report evidence")
        assert (await recipient.receive("message.new"))["message"]["id"] == message[
            "id"
        ]
        assert (
            await client.post(
                f"{BASE}/safety/reports",
                headers=bob_auth,
                json={
                    "category": "spam",
                    "target_type": "message",
                    "target_ref": message["id"],
                },
            )
        ).status_code == 204
        second = await send(sender, chat, "Unreported reply", message["id"])
        await recipient.receive("message.new")
        read = await recipient.send(
            "message.read", {"conversation_id": chat, "message_id": second["id"]}
        )
        await recipient.receive("message.read", read)
        async with db_sessions.begin() as db:
            await db.execute(
                update(Conversation)
                .where(Conversation.id == UUID(chat))
                .values(
                    expires_at=datetime.now(UTC) - timedelta(seconds=1),
                )
            )
        denied = await sender.send("message.send", draft(chat))
        assert (await sender.receive("error", denied))[
            "code"
        ] == "conversation_read_only"
        result = await client.get(f"{CONVERSATIONS}/{chat}/messages", headers=alice)
        assert result.json() == {"items": [], "next_cursor": None}
        listing = (await client.get(REQUESTS, headers=alice)).json()
        assert (
            next(row for row in listing if row["id"] == request_id)["introduction"]
            == ""
        )
        detail = (await client.get(f"{CONVERSATIONS}/{chat}", headers=alice)).json()
        assert detail["state"] == "expired" and detail["last_message"] is None
        async with db_sessions() as db:
            assert await sweep_one(db)
        for socket in (sender, recipient):
            expired = await socket.receive("conversation.lifecycle")
            assert expired["expired"] and expired["discard_history"]
        async with db_sessions() as db:
            assert (
                await db.scalar(
                    select(func.count())
                    .select_from(Message)
                    .where(Message.conversation_id == UUID(chat))
                )
                == 0
            )
            report = await db.scalar(
                select(Report).where(Report.target_ref == message["id"])
            )
            assert report.evidence == message["content"]
            assert report.evidence_expires_at > datetime.now(UTC)
    newer = await open_chat(client, bob, alice)
    assert newer.status_code == 200 and newer.json()["id"] != chat
    assert newer.json()["retention_mode"] == "permanent"


async def test_participant_controls_reopening_and_private_history_boundary(
    client, sockets, ticket_for
):
    alice, alice_auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    another = await client.post(
        f"{BASE}/auth/login",
        json={"identifier": bob["username"], "password": "some strong password"},
    )
    assert another.status_code == 200
    second_device = {"Authorization": f"Bearer {another.json()['access_token']}"}
    chat = (await open_chat(client, bob, alice_auth)).json()["id"]
    room = f"{CONVERSATIONS}/{chat}"
    async with (
        sockets(await ticket_for(alice_auth)) as first,
        sockets(await ticket_for(bob_auth)) as second,
        sockets(await ticket_for(second_device)) as other_device,
    ):
        previous = await send(first, chat, "Original message")
        await second.receive("message.new")
        assert (
            await client.post(f"{room}/clear-history", headers=bob_auth)
        ).status_code == 204
        cleared = await second.receive("conversation.lifecycle")
        assert cleared["hidden_through"] == previous["id"]
        assert await other_device.receive("conversation.lifecycle") == cleared
        reply = await send(first, chat, "A new reply", previous["id"])
        peer_copy = (await second.receive("message.new"))["message"]
        assert peer_copy["id"] == reply["id"] and peer_copy["reply"] is None
        for token, count in ((alice_auth, 2), (bob_auth, 1)):
            history = (await client.get(f"{room}/messages", headers=token)).json()
            assert len(history["items"]) == count
        assert (
            await client.post(
                f"{room}/archive", headers=bob_auth, json={"enabled": True}
            )
        ).status_code == 204
        assert not (await client.get(CONVERSATIONS, headers=bob_auth)).json()["items"]
        archived = (
            await client.get(CONVERSATIONS, headers=bob_auth, params={"archived": True})
        ).json()["items"]
        assert [item["id"] for item in archived] == [chat]
        assert (
            await client.post(f"{room}/close", headers=alice_auth)
        ).status_code == 204
        denied = await first.send("message.send", draft(chat))
        assert (await first.receive("error", denied))[
            "code"
        ] == "conversation_read_only"
        assert (
            len(
                (await client.get(f"{room}/messages", headers=alice_auth)).json()[
                    "items"
                ]
            )
            == 2
        )
        offered = await client.post(
            f"{room}/retention-offer",
            headers=alice_auth,
            json={
                "reopen": True,
                "terms": {"mode": "closing", "seconds": 3600},
            },
        )
        assert offered.status_code == 201, offered.text
        decision = f"{room}/retention-offer/{offered.json()['id']}"
        assert (
            await client.post(decision, headers=alice_auth, json={"action": "accept"})
        ).status_code == 403
        assert (
            await client.post(decision, headers=bob_auth, json={"action": "accept"})
        ).status_code == 204
        reopened = (await client.get(room, headers=alice_auth)).json()
        assert reopened["state"] == "active" and reopened["retention_mode"] == "closing"
        assert (
            await client.post(
                f"{room}/request-mute", headers=bob_auth, json={"enabled": True}
            )
        ).status_code == 204
        assert (
            await client.post(f"{room}/close", headers=alice_auth)
        ).status_code == 204
        assert (
            await client.post(
                REQUESTS,
                headers=alice_auth,
                json={
                    "user_id": bob["id"],
                    "introduction": "New request",
                },
            )
        ).status_code == 404


async def test_pulselink_single_use_preview_and_revocation(client):
    _, owner_auth = await new_user(client)
    _, first = await new_user(client)
    _, second = await new_user(client)
    created = await client.post(
        LINKS, headers=owner_auth, json={"terms": {"mode": "ephemeral", "seconds": 900}}
    )
    assert created.status_code == 201, created.text
    token = {"token": created.json()["token"]}
    assert len(token["token"]) == 43
    active = (await client.get(LINKS, headers=owner_auth)).json()
    assert active and "token" not in active[0]
    preview = await client.post(f"{LINKS}/preview", json=token, headers=first)
    assert preview.status_code == 200
    assert preview.json()["sender"] is None
    assert preview.json()["terms"]["mode"] == "ephemeral"
    assert (
        await client.post(f"{LINKS}/accept", json=token, headers=owner_auth)
    ).status_code == 404
    results = await asyncio.gather(
        client.post(f"{LINKS}/accept", json=token, headers=first),
        client.post(f"{LINKS}/accept", json=token, headers=second),
    )
    assert sorted(result.status_code for result in results) == [201, 404]
    assert (
        next(result for result in results if result.status_code == 201).json()[
            "retention_mode"
        ]
        == "ephemeral"
    )
    other = (
        await client.post(
            LINKS, headers=owner_auth, json={"terms": {"mode": "permanent"}}
        )
    ).json()
    assert (
        await client.post(f"{LINKS}/{other['id']}/revoke", headers=second)
    ).status_code == 404
    assert (
        await client.post(f"{LINKS}/{other['id']}/revoke", headers=owner_auth)
    ).status_code == 204
    assert (
        await client.post(
            f"{LINKS}/preview", headers=first, json={"token": other["token"]}
        )
    ).status_code == 404


async def test_message_waiting_on_conversation_lock_obeys_database_deadline(
    client,
    db_sessions,
    sockets,
    ticket_for,
):
    _, sender = await new_user(client)
    recipient, receiver = await new_user(client)
    created = await client.post(
        REQUESTS,
        headers=sender,
        json={
            "user_id": recipient["id"],
            "introduction": "Chat with concurrent deadline",
            "terms": {"mode": "ephemeral", "seconds": 900},
        },
    )
    accepted = await client.post(
        f"{REQUESTS}/{created.json()['id']}/accept", headers=receiver
    )
    assert accepted.status_code == 200
    chat = accepted.json()["conversation_id"]
    async with sockets(await ticket_for(sender)) as socket:
        async with db_sessions.begin() as db:
            row = await db.get(Conversation, UUID(chat), with_for_update=True)
            request = await socket.send(
                "message.send", draft(chat, "Queued at the deadline")
            )
            await asyncio.sleep(0.1)
            row.expires_at = datetime.now(UTC) - timedelta(seconds=1)
        denied = await socket.receive("error", request)
        assert denied["code"] == "conversation_read_only"
    async with db_sessions() as db:
        assert (
            await db.scalar(
                select(func.count())
                .select_from(Message)
                .where(Message.conversation_id == UUID(chat))
            )
            == 0
        )
        assert await sweep_one(db)
