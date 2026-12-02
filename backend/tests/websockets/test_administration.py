from asyncio import timeout
from datetime import UTC, datetime, timedelta
from secrets import token_bytes, token_urlsafe
from uuid import UUID

import pytest
from cryptography.fernet import Fernet
from pydantic import SecretStr
from sqlalchemy import select
from sqlalchemy.exc import IntegrityError

from app.core.config import settings
from app.core.security import hash_password
from app.models import AuditEvent, StaffCredential, StaffSession, User
from app.services import staff_auth
from tests.integration.test_auth import COOKIE
from tests.integration.test_conversations import BASE, new_user, open_chat
from tests.websockets.test_messaging import draft

pytestmark = pytest.mark.asyncio
ADMIN = f"{BASE}/admin"


@pytest.fixture
async def staff_fixture(client, db_sessions, monkeypatch):
    secret = Fernet.generate_key()
    monkeypatch.setattr(settings, "STAFF_TOTP_KEY", SecretStr(secret.decode()))
    for limiter in (
        staff_auth.ip_limit,
        staff_auth.account_limit,
        staff_auth.credential_limit,
        staff_auth.blocked_events,
    ):
        limiter.attempts.clear()
    monkeypatch.setattr(staff_auth, "time", lambda: 1_800_000_000.0)

    async def create(role):
        profile, bearer = await new_user(client)
        user_id = UUID(profile["id"])
        password = token_urlsafe(24)
        seed = token_bytes(20)
        async with db_sessions.begin() as db:
            user = await db.get(User, user_id)
            user.role = role
            db.add(
                StaffCredential(
                    user_id=user_id,
                    password_hash=await hash_password(password),
                    totp_ciphertext=Fernet(secret).encrypt(seed).decode(),
                )
            )
        return (
            profile,
            bearer,
            {
                "username": profile["username"],
                "password": password,
                "code": staff_auth.totp(seed, 60_000_000),
            },
        )

    return create


async def test_staff_mfa_and_separate_revocable_session(
    client, db_sessions, staff_fixture, monkeypatch
):
    profile, bearer, credentials = await staff_fixture("admin")
    assert (await client.get(f"{ADMIN}/overview", headers=bearer)).status_code == 401
    invalid_code = f"{(int(credentials['code']) + 1) % 1_000_000:06d}"
    denial = await client.post(
        f"{ADMIN}/login", json=credentials | {"code": invalid_code}
    )
    assert denial.status_code == 401
    assert (
        await client.post(
            f"{ADMIN}/login",
            json=credentials,
            headers={"Origin": "https://elsewhere.example"},
        )
    ).status_code == 403
    monkeypatch.setattr(settings, "FRONTEND_ORIGIN", "https://testserver")
    monkeypatch.setattr(settings, "ENVIRONMENT", "production")
    client.headers["Origin"] = settings.FRONTEND_ORIGIN
    signed_in = await client.post(f"{ADMIN}/login", json=credentials)
    assert signed_in.status_code == 200, signed_in.text
    assert signed_in.json() == {
        "id": profile["id"],
        "username": profile["username"],
        "role": "admin",
    }
    cookie = signed_in.headers["set-cookie"]
    assert cookie.startswith("__Host-pulsechat_staff=")
    assert all(
        value in cookie
        for value in ("HttpOnly", "Secure", "SameSite=strict", "Max-Age=1200", "Path=/")
    )
    assert signed_in.headers["cache-control"] == "no-store"
    assert (await client.get(f"{ADMIN}/overview")).status_code == 200
    assert (await client.post(f"{ADMIN}/login", json=credentials)).status_code == 401
    assert (await client.get(f"{ADMIN}/events/security")).status_code == 200
    async with db_sessions.begin() as db:
        entry = await db.scalar(
            select(StaffSession).where(StaffSession.user_id == UUID(profile["id"]))
        )
        entry.expires_at = datetime.now(UTC) - timedelta(seconds=1)
    assert (await client.get(f"{ADMIN}/me")).status_code == 401
    async with db_sessions() as db:
        events = (
            await db.scalars(
                select(AuditEvent.action).where(
                    AuditEvent.actor_id == UUID(profile["id"])
                )
            )
        ).all()
        assert "staff_login" in events


async def test_report_scope_and_suspension_on_open_socket(
    client, db_sessions, staff_fixture, sockets, ticket_for
):
    helper, _, credentials = await staff_fixture("moderator")
    joined = await client.post(
        f"{BASE}/auth/guest", json={"username": "qa_" + token_bytes(8).hex()}
    )
    assert joined.status_code == 201
    credentials_guest = joined.json()
    sender = credentials_guest["user"]
    sender_headers = {"Authorization": "Bearer " + credentials_guest["access_token"]}
    cookie = client.cookies.get(COOKIE)
    receiver, receiver_headers = await new_user(client)
    chat = (await open_chat(client, receiver, sender_headers)).json()["id"]
    old_ticket = await ticket_for(sender_headers)
    async with sockets(await ticket_for(sender_headers)) as ws:
        request_id = await ws.send(
            "message.send", draft(chat, "Evidence selected by recipient")
        )
        message = (await ws.receive("message.ack", request_id))["message"]
        result = await client.post(
            f"{BASE}/safety/reports",
            headers=receiver_headers,
            json={
                "target_type": "message",
                "target_ref": message["id"],
                "category": "spam",
            },
        )
        assert result.status_code == 204
        assert (
            await client.post(f"{ADMIN}/login", json=credentials)
        ).status_code == 200
        assert (await client.get(f"{ADMIN}/events/audit")).status_code == 403
        assert (
            await client.post(
                f"{ADMIN}/users/{sender['id']}/sanctions",
                json={
                    "kind": "ban",
                    "reason": "A reason",
                },
            )
        ).status_code == 403
        reports = (
            await client.get(f"{ADMIN}/reports", params={"state": "pending"})
        ).json()["items"]
        report = next(row for row in reports if row["subject_id"] == sender["id"])
        assert "evidence" not in report and "reporter_id" not in report
        path = f"{ADMIN}/reports/{report['id']}"
        evidence = (await client.post(path + "/evidence")).json()
        assert evidence["evidence"] == message["content"]
        assert "reporter_id" not in evidence and "target_ref" not in evidence
        assert (await client.patch(path, json={"state": "resolved"})).status_code == 409
        for state in ("reviewing", "resolved"):
            assert (await client.patch(path, json={"state": state})).status_code == 204
        result = await client.post(
            f"{ADMIN}/users/{sender['id']}/sanctions",
            json={
                "kind": "suspension",
                "reason": "Repeated policy violation",
                "minutes": 10,
            },
        )
        assert result.status_code == 201, result.text
        async with timeout(10):
            while (outgoing := await ws.outgoing.get())["type"] != "websocket.close":
                pass
        assert outgoing["code"] == 4401
    async with sockets(old_ticket, expected=False):
        pass
    assert (
        await client.get(f"{BASE}/auth/me", headers=sender_headers)
    ).status_code == 401
    assert (
        await client.post(
            f"{BASE}/auth/refresh", headers={"Cookie": f"{COOKIE}={cookie}"}
        )
    ).status_code == 401
    assert (
        await client.post(
            f"{BASE}/auth/recover", json={"key": credentials_guest["recovery_key"]}
        )
    ).status_code == 401
    assert (
        await client.get(
            f"{BASE}/conversations/{chat}/messages", headers=receiver_headers
        )
    ).status_code == 200
    assert (
        await client.get(f"{BASE}/conversations/{chat}/messages")
    ).status_code == 401
    assert (
        await client.post(f"{ADMIN}/sanctions/{result.json()['id']}/revoke")
    ).status_code == 204
    assert (
        await client.get(f"{BASE}/auth/me", headers=sender_headers)
    ).status_code == 401
    async with db_sessions() as db:
        events = (
            await db.scalars(
                select(AuditEvent.action).where(
                    AuditEvent.actor_id == UUID(helper["id"])
                )
            )
        ).all()
        assert {
            "report_evidence_read",
            "report_resolved",
            "sanction_suspension",
            "sanction_revoked",
        } <= set(events)


async def test_guest_role_and_approved_identity_erasure(
    client, db_sessions, staff_fixture
):
    _, _, credentials = await staff_fixture("admin")
    guest = await client.post(
        f"{BASE}/auth/guest", json={"username": "guest_" + token_bytes(8).hex()}
    )
    assert guest.status_code == 201
    session = guest.json()
    id = UUID(session["user"]["id"])
    auth = {"Authorization": "Bearer " + session["access_token"]}
    async with db_sessions() as db:
        user = await db.get(User, id)
        user.role = "admin"
        with pytest.raises(IntegrityError):
            await db.commit()
    assert (await client.get(f"{ADMIN}/me", headers=auth)).status_code == 401
    assert (
        await client.post(
            f"{BASE}/data/requests", headers=auth, json={"kind": "erasure"}
        )
    ).status_code == 204
    own = (await client.get(f"{BASE}/data/requests", headers=auth)).json()
    assert len(own) == 1 and own[0]["kind"] == "erasure"
    assert (await client.post(f"{ADMIN}/login", json=credentials)).status_code == 200
    listing = (await client.get(f"{ADMIN}/data")).json()["items"]
    assert any(entry["id"] == own[0]["id"] for entry in listing)
    assert (
        await client.patch(f"{ADMIN}/data/{own[0]['id']}", json={"resolution": "erase"})
    ).status_code == 204
    assert (await client.get(f"{BASE}/auth/me", headers=auth)).status_code == 401
    assert (await client.post(f"{BASE}/auth/refresh")).status_code == 401
    assert (
        await client.post(f"{BASE}/auth/recover", json={"key": session["recovery_key"]})
    ).status_code == 401
    async with db_sessions() as db:
        row = await db.get(User, id)
        assert row.username != session["user"]["username"] and row.recovery_hash is None
