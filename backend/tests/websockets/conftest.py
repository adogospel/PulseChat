import asyncio
import json
from contextlib import asynccontextmanager
from uuid import uuid4

import pytest

from app.core.config import settings
from app.main import app
from app.websockets.manager import manager
from app.websockets.router import websocket_sessions
from app.websockets.security import PROTOCOL, tickets

EVENT_TIMEOUT = 10


class Socket:
    def __init__(self, incoming, outgoing):
        self.incoming = incoming
        self.outgoing = outgoing

    async def send(self, kind: str, payload: dict) -> str:
        request_id = str(uuid4())
        await self.incoming.put(
            {
                "type": "websocket.receive",
                "text": json.dumps(
                    {"type": kind, "request_id": request_id, "payload": payload}
                ),
            }
        )
        return request_id

    async def receive(
        self, kind: str, request_id: str | None = None, timeout: float = EVENT_TIMEOUT
    ):
        async with asyncio.timeout(timeout):
            while True:
                outgoing = await self.outgoing.get()
                assert outgoing["type"] == "websocket.send"
                frame = json.loads(outgoing["text"])
                if frame["type"] == kind and (
                    request_id is None or frame["request_id"] == request_id
                ):
                    return frame["payload"]


@pytest.fixture
def sockets(db_sessions, monkeypatch):
    monkeypatch.setitem(
        app.dependency_overrides, websocket_sessions, lambda: db_sessions
    )
    manager.__init__()
    tickets.tickets.clear()

    @asynccontextmanager
    async def connect(ticket, *, origin=settings.FRONTEND_ORIGIN, expected=True):
        incoming = asyncio.Queue()
        outgoing = asyncio.Queue()
        await incoming.put({"type": "websocket.connect"})
        scope = {
            "type": "websocket",
            "path": "/ws",
            "raw_path": b"/ws",
            "root_path": "",
            "scheme": "ws",
            "query_string": b"",
            "headers": [(b"origin", origin.encode())],
            "subprotocols": [PROTOCOL, f"ticket.{ticket}"],
            "client": ("127.0.0.1", 50000),
            "server": ("localhost", 8000),
            "asgi": {"version": "3.0", "spec_version": "2.4"},
        }
        task = asyncio.create_task(app(scope, incoming.get, outgoing.put))
        try:
            first = await asyncio.wait_for(outgoing.get(), EVENT_TIMEOUT)
            if expected:
                assert first["type"] == "websocket.accept"
                assert first["subprotocol"] == PROTOCOL
                ws = Socket(incoming, outgoing)
                assert (await ws.receive("connection.ready"))[
                    "heartbeat_interval_ms"
                ] == 15000
                yield ws
            else:
                assert first["type"] == "websocket.close"
                yield None
        finally:
            await incoming.put({"type": "websocket.disconnect", "code": 1000})
            await asyncio.wait_for(task, EVENT_TIMEOUT)

    return connect


@pytest.fixture
def ticket_for(client):
    async def issue(auth):
        response = await client.post("/api/v1/auth/ws-ticket", headers=auth)
        assert response.status_code == 201
        assert response.headers["cache-control"] == "no-store"
        return response.json()["ticket"]

    return issue
