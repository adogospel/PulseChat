import json
from datetime import UTC, datetime, timedelta
from secrets import token_bytes
from uuid import UUID, uuid4

import http_ece
import httpx
import jwt
import pytest
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.serialization import Encoding, PublicFormat
from pydantic import SecretStr
from sqlalchemy import delete, func, select, update
from sqlalchemy.exc import SQLAlchemyError

from app.core.config import settings
from app.models import (
    Message,
    ProductActivity,
    PushJob,
    PushPreference,
    PushSubscription,
    User,
)
from app.schemas.message import ReadMessage, SendMessage
from app.services import pulse_push
from app.services.message_service import mark_read, send_message
from app.services.product_analytics import dashboard
from app.services.pulse_push import deliver_one, enqueue, schedule_expiry
from app.services.push_transport import encode
from tests.integration.test_conversations import BASE, new_user, open_chat

PUSH = f"{BASE}/push"
SAFETY = f"{BASE}/safety"


@pytest.fixture
async def vapid(monkeypatch, db_sessions):
    private = ec.generate_private_key(ec.SECP256R1())
    value = private.private_numbers().private_value.to_bytes(32, "big")
    monkeypatch.setattr(settings, "VAPID_PRIVATE_KEY", SecretStr(encode(value)))
    monkeypatch.setattr(settings, "VAPID_SUBJECT", "mailto:qa@example.test")
    async with db_sessions.begin() as db:
        await db.execute(delete(PushSubscription))
    return private.public_key()


def device():
    private = ec.generate_private_key(ec.SECP256R1())
    point = private.public_key().public_bytes(
        Encoding.X962, PublicFormat.UncompressedPoint
    )
    auth = token_bytes(16)
    endpoint = "https://fcm.googleapis.com/fcm/send/" + encode(token_bytes(32))
    return (
        {"endpoint": endpoint, "keys": {"p256dh": encode(point), "auth": encode(auth)}},
        private,
        auth,
    )


async def enable(client, headers):
    payload, private, auth = device()
    response = await client.post(f"{PUSH}/subscription", headers=headers, json=payload)
    assert response.status_code == 204, response.text
    return payload, private, auth


async def due(db_sessions):
    async with db_sessions.begin() as db:
        await db.execute(
            update(PushJob)
            .where(PushJob.finished_at.is_(None))
            .values(available_at=datetime.now(UTC) - timedelta(seconds=1))
        )


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/fcm/send/some-valid-looking-endpoint",
        "https://127.0.0.1/fcm/send/some-valid-looking-endpoint",
        "https://fcm.googleapis.com.example.test/fcm/send/some-valid-looking-endpoint",
        "https://fcm.googleapis.com:443/fcm/send/some-valid-looking-endpoint",
        "https://example.test@fcm.googleapis.com/fcm/send/some-valid-looking-endpoint",
        "https://fcm.googleapis.com/admin/some-valid-looking-endpoint",
        "https://fcm.googleapis.com/fcm/send/some-valid-looking-endpoint?redirect=1",
    ],
)
async def test_registration_rejects_untrusted_endpoints(client, vapid, endpoint):
    _, headers = await new_user(client)
    data, _, _ = device()
    data["endpoint"] = endpoint
    response = await client.post(f"{PUSH}/subscription", headers=headers, json=data)
    assert response.status_code == 422
    assert endpoint not in response.text


async def test_request_is_encrypted_deduplicated_retried_and_removed(
    client, db_sessions, vapid
):
    sender, sender_auth = await new_user(client)
    recipient, recipient_auth = await new_user(client)
    second = await client.post(
        f"{BASE}/auth/login",
        json={
            "identifier": recipient["username"],
            "password": "some strong password",
        },
    )
    assert second.status_code == 200
    other = {"Authorization": "Bearer " + second.json()["access_token"]}
    registered, private, auth = await enable(client, recipient_auth)
    assert (
        await client.post(f"{PUSH}/subscription", headers=other, json=registered)
    ).status_code == 409
    await enable(client, other)
    assert (await client.post(f"{PUSH}/unsubscribe", headers=other)).status_code == 204
    response = await client.post(
        f"{SAFETY}/requests",
        headers=sender_auth,
        json={"user_id": recipient["id"], "introduction": "Private introduction"},
    )
    assert response.status_code == 201
    request_id = UUID(response.json()["id"])
    async with db_sessions.begin() as db:
        await enqueue(
            db,
            UUID(recipient["id"]),
            "request",
            f"request:{request_id}",
            request_id=request_id,
            actor_id=UUID(sender["id"]),
        )
        assert await db.scalar(select(func.count()).select_from(PushJob)) == 1

    seen = []

    def provider(request):
        assert str(request.url) == registered["endpoint"]
        token = request.headers["Authorization"].split("t=", 1)[1].split(",")[0]
        assert (
            jwt.decode(
                token,
                vapid,
                algorithms=["ES256"],
                audience="https://fcm.googleapis.com",
            )["sub"]
            == settings.VAPID_SUBJECT
        )
        assert request.headers["Content-Encoding"] == "aes128gcm"
        data = json.loads(
            http_ece.decrypt(
                request.content,
                private_key=private,
                auth_secret=auth,
                version="aes128gcm",
            )
        )
        assert data == {
            "kind": "request",
            "path": "/contacts",
            "tag": request.headers["Topic"],
        }
        seen.append(data)
        if len(seen) == 1:
            return httpx.Response(503, headers={"Retry-After": "60"})
        return httpx.Response(410)

    async with httpx.AsyncClient(
        transport=httpx.MockTransport(provider), follow_redirects=False
    ) as push:
        await due(db_sessions)
        assert await deliver_one(push, db_sessions)
        assert not await deliver_one(push, db_sessions)
        async with db_sessions() as db:
            job = await db.scalar(select(PushJob))
            assert job.attempts == 1 and job.finished_at is None
            assert job.available_at > datetime.now(UTC) + timedelta(seconds=45)
        await due(db_sessions)
        assert await deliver_one(push, db_sessions)
    assert seen[0] == seen[1]
    assert not (await client.get(PUSH, headers=recipient_auth)).json()["subscribed"]


async def test_eligibility_reminders_and_logout(client, db_sessions, vapid):
    owner, owner_auth = await new_user(client)
    other, other_auth = await new_user(client)
    await enable(client, other_auth)
    await enable(client, owner_auth)
    sent = await client.post(
        f"{SAFETY}/requests",
        headers=owner_auth,
        json={
            "user_id": other["id"],
            "introduction": "Time-limited",
            "terms": {"mode": "ephemeral", "seconds": 900},
        },
    )
    assert sent.status_code == 201
    accepted = await client.post(
        f"{SAFETY}/requests/{sent.json()['id']}/accept", headers=other_auth
    )
    assert accepted.status_code == 200
    conversation = UUID(accepted.json()["conversation_id"])
    async with db_sessions() as db:
        await schedule_expiry(db)
        await schedule_expiry(db)
        assert (
            await db.scalar(
                select(func.count())
                .select_from(PushJob)
                .where(PushJob.kind == "expiry")
            )
            == 2
        )

    values = (await client.get(PUSH, headers=other_auth)).json()["preferences"]
    updated = await client.patch(
        f"{PUSH}/preferences", headers=other_auth, json={**values, "expiry": False}
    )
    assert updated.status_code == 200
    assert (
        await client.post(f"{SAFETY}/blocks/{other['id']}", headers=owner_auth)
    ).status_code == 204
    calls = []
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda req: calls.append(req) or httpx.Response(201)
        )
    ) as push:
        await due(db_sessions)
        while await deliver_one(push, db_sessions):
            pass
    assert calls == []
    # The shared client still has the second identity's login cookie.
    assert (await client.post(f"{BASE}/auth/logout")).status_code == 204
    async with db_sessions() as db:
        assert (
            await db.scalar(
                select(PushSubscription.id).where(
                    PushSubscription.user_id == UUID(other["id"])
                )
            )
            is None
        )
        assert (
            await db.scalar(
                select(PushJob.id).where(
                    PushJob.conversation_id == conversation,
                    PushJob.finished_at.is_(None),
                )
            )
            is None
        )


async def test_adoption_dedup_retention_and_optout(client, db_sessions):
    user, headers = await new_user(client)
    addr = UUID(user["id"])
    now = datetime.now(UTC)
    async with db_sessions.begin() as db:
        (await db.get(User, addr)).created_at = now - timedelta(days=8)
    preferences = (await client.get(PUSH, headers=headers)).json()["preferences"]
    assert preferences["analytics"] is False
    for _ in range(2):
        assert (
            await client.post(
                f"{PUSH}/activity", headers=headers, json={"kind": "active"}
            )
        ).status_code == 204
    async with db_sessions() as db:
        assert not await db.scalar(
            select(ProductActivity).where(ProductActivity.user_id == addr)
        )

    assert (
        await client.patch(
            f"{PUSH}/preferences",
            headers=headers,
            json={**preferences, "analytics": True},
        )
    ).status_code == 200
    for kind in ("active", "share", "share"):
        assert (
            await client.post(f"{PUSH}/activity", headers=headers, json={"kind": kind})
        ).status_code == 204
    async with db_sessions.begin() as db:
        (await db.get(PushPreference, addr)).analytics_since = now.date() - timedelta(
            days=8
        )
        await db.execute(
            update(ProductActivity)
            .where(
                ProductActivity.user_id == addr,
                ProductActivity.kind == "active",
            )
            .values(day=now.date() - timedelta(days=1))
        )
        data = await dashboard(db)
        assert data["shares"] >= 1 and data["retention"]["7"]["returned"] >= 1
        assert (
            await db.scalar(
                select(func.count())
                .select_from(ProductActivity)
                .where(ProductActivity.user_id == addr)
            )
            == 2
        )
    assert (
        await client.get(f"{BASE}/admin/adoption", headers=headers)
    ).status_code == 401
    assert (
        await client.patch(f"{PUSH}/preferences", headers=headers, json=preferences)
    ).status_code == 200
    async with db_sessions() as db:
        assert not await db.scalar(
            select(ProductActivity).where(ProductActivity.user_id == addr)
        )


async def test_messages_survive_outbox_failure_and_read_messages_are_suppressed(
    client,
    db_sessions,
    vapid,
    monkeypatch,
):
    writer, writer_auth = await new_user(client)
    recipient, recipient_auth = await new_user(client)
    opened = await open_chat(client, recipient, writer_auth)
    assert opened.status_code == 200
    conversation = UUID(opened.json()["id"])
    actor, target = UUID(writer["id"]), UUID(recipient["id"])
    await enable(client, recipient_auth)

    def unavailable(*_args):
        raise SQLAlchemyError("test outbox error")

    with monkeypatch.context() as patch:
        patch.setattr(pulse_push, "insert", unavailable)
        async with db_sessions.begin() as db:
            first, created = await send_message(
                db,
                actor,
                SendMessage(
                    conversation_id=conversation,
                    client_message_id=uuid4(),
                    content="This message remains durable",
                ),
            )
            assert created
    async with db_sessions.begin() as db:
        assert (
            await db.get(Message, int(first.id))
        ).content == "This message remains durable"
        message, created = await send_message(
            db,
            actor,
            SendMessage(
                conversation_id=conversation,
                client_message_id=uuid4(),
                content="Already read",
            ),
        )
        assert created
        await mark_read(
            db, target, ReadMessage(conversation_id=conversation, message_id=message.id)
        )
    calls = []
    async with httpx.AsyncClient(
        transport=httpx.MockTransport(
            lambda req: calls.append(req) or httpx.Response(201)
        )
    ) as push:
        await due(db_sessions)
        assert await deliver_one(push, db_sessions)
    assert calls == []
