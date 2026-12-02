from datetime import UTC, datetime, timedelta
from uuid import UUID

import httpx
import pytest
from pydantic import SecretStr
from sqlalchemy import select, update

from app.core.config import settings
from app.models import ConversationRequest, Report, User
from app.services import turnstile
from app.services.contact_safety import expire_requests
from tests.integration.test_conversations import BASE, new_user, open_chat
from tests.websockets.test_messaging import draft

pytestmark = pytest.mark.asyncio
SAFETY = f"{BASE}/safety"


async def test_visibility_preferences_and_presence(client, sockets, ticket_for):
    alice, auth = await new_user(client)
    bob, bob_auth = await new_user(client, "Distinctive River")

    async def search(term):
        reply = await client.get(
            f"{BASE}/users/search", headers=auth, params={"q": term}
        )
        assert reply.status_code == 200
        return reply.json()

    assert await search("Distinctive River") == []
    assert (await search(bob["username"]))[0]["id"] == bob["id"]
    assert (await search(bob["pulse_id"].upper()))[0]["id"] == bob["id"]
    prefs = dict(
        visibility="public",
        allow_requests=True,
        share_online=False,
        share_last_seen=False,
    )
    assert (
        await client.patch(f"{SAFETY}/privacy", headers=bob_auth, json=prefs)
    ).status_code == 200
    assert (await search("Distinctive River"))[0]["id"] == bob["id"]
    chat = (await open_chat(client, bob, auth)).json()["id"]
    prefs.update(visibility="invisible", allow_requests=False)
    assert (
        await client.patch(f"{SAFETY}/privacy", headers=bob_auth, json=prefs)
    ).status_code == 200
    assert await search(bob["username"]) == await search(bob["pulse_id"]) == []
    stranger, other = await new_user(client)
    assert (
        await client.post(
            f"{SAFETY}/requests",
            headers=other,
            json=dict(user_id=bob["id"], introduction="Hello"),
        )
    ).status_code == 404
    assert (
        await client.post(
            f"{SAFETY}/requests",
            headers=bob_auth,
            json=dict(user_id=stranger["id"], introduction="Hello"),
        )
    ).status_code == 201
    async with sockets(await ticket_for(bob_auth)):
        peer = (await client.get(f"{BASE}/conversations/{chat}", headers=auth)).json()[
            "peer"
        ]
        assert peer["online"] is False and peer["last_seen_at"] is None
    assert alice["id"] != bob["id"]


async def test_block_on_open_socket_preserves_history_and_restricts_reports(
    client, db_sessions, sockets, ticket_for
):
    alice, auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    _, outsider = await new_user(client)
    chat = (await open_chat(client, bob, auth)).json()["id"]
    history = f"{BASE}/conversations/{chat}/messages"
    async with (
        sockets(await ticket_for(auth)) as sender,
        sockets(await ticket_for(bob_auth)) as receiver,
    ):
        req = await sender.send("message.send", draft(chat, "Only this evidence"))
        item = (await sender.receive("message.ack", req))["message"]
        await receiver.receive("message.new")
        assert (
            await client.post(f"{SAFETY}/blocks/{alice['id']}", headers=bob_auth)
        ).status_code == 204
        await sender.receive("relationship.updated")
        for ws in (sender, receiver):
            req = await ws.send("message.send", draft(chat, "Blocked"))
            assert (await ws.receive("error", req))["code"] == "contact_restricted"
            req = await ws.send("typing.start", {"conversation_id": chat})
            assert (await ws.receive("error", req))["code"] == "contact_restricted"
        summary = await client.get(f"{BASE}/conversations/{chat}", headers=auth)
        assert summary.json()["can_message"] is False
        assert summary.json()["peer"]["online"] is False
        assert (await client.get(history, headers=bob_auth)).json()["items"] == [item]
        report = dict(target_type="message", target_ref=item["id"], category="spam")
        assert (
            await client.post(f"{SAFETY}/reports", headers=outsider, json=report)
        ).status_code == 404
        assert (
            await client.post(f"{SAFETY}/reports", headers=bob_auth, json=report)
        ).status_code == 204
        assert (
            await client.post(f"{SAFETY}/reports", headers=bob_auth, json=report)
        ).status_code == 409
        async with db_sessions() as db:
            stored = await db.scalar(
                select(Report).where(Report.target_ref == item["id"])
            )
            assert stored.evidence == "Only this evidence"
            assert stored.reporter_id == UUID(bob["id"])
        assert (
            await client.post(f"{SAFETY}/blocks/{alice['id']}/remove", headers=bob_auth)
        ).status_code == 204
        req = await sender.send("message.send", draft(chat, "Restored"))
        assert (await sender.receive("message.ack", req))["message"][
            "content"
        ] == "Restored"


async def test_pending_badge_expiration_and_block_cancellation(
    client, db_sessions, sockets, ticket_for
):
    alice, first = await new_user(client)
    bob, second = await new_user(client)
    carol, third = await new_user(client)
    async with sockets(await ticket_for(second)) as inbox:
        made = await client.post(
            f"{SAFETY}/requests",
            headers=first,
            json=dict(user_id=bob["id"], introduction="Test introductions"),
        )
        assert made.status_code == 201
        await inbox.receive("requests.updated")
        first_id = made.json()["id"]
        listing = await client.get(f"{SAFETY}/requests", headers=second)
        assert listing.json()[0]["seen"] is False
        assert (
            await client.post(f"{SAFETY}/requests/seen", headers=second)
        ).status_code == 204
        assert (await client.get(f"{SAFETY}/requests", headers=second)).json()[0][
            "seen"
        ]
        assert (
            await client.post(f"{SAFETY}/requests/{first_id}/accept", headers=first)
        ).status_code == 403
        async with db_sessions() as db:
            await db.execute(
                update(ConversationRequest)
                .where(ConversationRequest.id == UUID(first_id))
                .values(expires_at=datetime.now(UTC) - timedelta(seconds=1))
            )
            await db.commit()
            await expire_requests(db)
        assert (
            await client.post(f"{SAFETY}/requests/{first_id}/accept", headers=second)
        ).status_code == 409
        assert (await client.get(f"{SAFETY}/requests", headers=second)).json()[0][
            "state"
        ] == "expired"
    pending = await client.post(
        f"{SAFETY}/requests",
        headers=first,
        json=dict(user_id=carol["id"], introduction="Will be cancelled"),
    )
    assert pending.status_code == 201
    assert (
        await client.post(f"{SAFETY}/blocks/{alice['id']}", headers=third)
    ).status_code == 204
    assert (await client.get(f"{SAFETY}/requests", headers=third)).json()[0][
        "state"
    ] == "cancelled"


async def test_repetitive_spam_escalates_to_persisted_suspension(
    client, db_sessions, sockets, ticket_for, monkeypatch
):
    monkeypatch.setattr("app.middleware.rate_limit.monotonic", lambda: 1000.0)
    alice, auth = await new_user(client)
    bob, _ = await new_user(client)
    chat = (await open_chat(client, bob, auth)).json()["id"]
    async with sockets(await ticket_for(auth)) as sender:
        for _ in range(3):
            req = await sender.send("message.send", draft(chat, " repeated   spam "))
            await sender.receive("message.ack", req)
        for _ in range(4):
            req = await sender.send("message.send", draft(chat, "Repeated spam"))
            error = await sender.receive("error", req)
            assert error["code"] == "message_cooldown"
        assert error["retry_after"] == 600
    async with db_sessions() as db:
        assert (await db.get(User, UUID(alice["id"]))).suspended_until > datetime.now(
            UTC
        )


async def test_turnstile_fails_closed_and_validates_action_expiry_and_replay(
    monkeypatch,
):
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    monkeypatch.setattr(settings, "TURNSTILE_MODE", "development")
    monkeypatch.setattr(settings, "TURNSTILE_SITE_KEY", "test-site")
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", None)
    with pytest.raises(Exception) as missing:
        await turnstile.verify_challenge("input", "identity")
    assert missing.value.status_code == 503
    monkeypatch.setattr(settings, "TURNSTILE_SECRET_KEY", SecretStr("test-secret"))
    monkeypatch.setattr(settings, "TURNSTILE_HOSTNAME", "expected.example")
    result = {
        "success": True,
        "hostname": "expected.example",
        "action": "identity",
        "challenge_ts": datetime.now(UTC).isoformat(),
    }

    class Siteverify:
        def __init__(self, **_):
            pass

        async def __aenter__(self):
            return self

        async def __aexit__(self, *_):
            pass

        async def post(self, url, **_):
            return httpx.Response(200, json=result, request=httpx.Request("POST", url))

    monkeypatch.setattr(turnstile.httpx, "AsyncClient", Siteverify)
    turnstile._used.clear()
    await turnstile.verify_challenge("valid", "identity")
    for token, action in (("valid", "identity"), ("mismatch", "contact")):
        with pytest.raises(Exception) as denied:
            await turnstile.verify_challenge(token, action)
        assert denied.value.status_code == 403
    result["challenge_ts"] = (datetime.now(UTC) - timedelta(minutes=6)).isoformat()
    with pytest.raises(Exception) as stale:
        await turnstile.verify_challenge("expired", "identity")
    assert stale.value.status_code == 403
