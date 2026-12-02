"""Small localhost-only PulseChat smoke and load test through Nginx."""

import argparse
import asyncio
import json
from collections import Counter
from math import ceil
from time import perf_counter
from urllib.parse import urlsplit
from uuid import uuid4

import httpx
from websockets.asyncio.client import connect


def timings(samples: list[float], elapsed: float) -> dict:
    ordered = sorted(samples)
    return {
        "count": len(samples),
        "per_second": round(len(samples) / elapsed, 2),
        "p50_ms": round(ordered[ceil(len(ordered) * 0.50) - 1], 2),
        "p95_ms": round(ordered[ceil(len(ordered) * 0.95) - 1], 2),
        "max_ms": round(ordered[-1], 2),
    }


async def receive(socket, kind: str, request_id: str | None = None):
    async with asyncio.timeout(15):
        while True:
            frame = json.loads(await socket.recv())
            if frame["type"] == "error":
                raise RuntimeError(f"WebSocket returned {frame['payload']['code']}")
            if frame["type"] == kind and (
                request_id is None or frame["request_id"] == request_id
            ):
                return frame["payload"]


async def guest(client: httpx.AsyncClient) -> str:
    result = await client.post(
        "/api/v1/auth/guest", json={"username": f"qa_{uuid4().hex[:12]}"}
    )
    assert result.status_code == 201, f"Guest onboarding returned {result.status_code}"
    client.headers["Authorization"] = f"Bearer {result.json()['access_token']}"
    return result.json()["user"]["id"]


async def protocols(client: httpx.AsyncClient) -> list[str]:
    result = await client.post("/api/v1/auth/ws-ticket")
    assert result.status_code == 201
    return ["pulsechat.v1", f"ticket.{result.json()['ticket']}"]


async def check_pwa(client: httpx.AsyncClient) -> None:
    for path in ("/admin", "/privacy", "/terms", "/community", "/support"):
        route = await client.get(path)
        assert route.status_code == 200 and "text/html" in route.headers["content-type"]
    manifest = await client.get("/manifest.webmanifest")
    assert (
        manifest.json()["start_url"] == "/chat" and len(manifest.json()["icons"]) >= 2
    )
    service_worker = await client.get("/sw.js")
    assert service_worker.status_code == 200 and "NetworkOnly" in service_worker.text
    staff = await client.get("/api/v1/admin/overview")
    assert staff.status_code == 401 and staff.headers["cache-control"] == "no-store"


async def test_http(clients: tuple[httpx.AsyncClient, httpx.AsyncClient]) -> dict:
    samples = []
    statuses: Counter[int] = Counter()
    start = perf_counter()

    async def requests(worker: int) -> None:
        for _ in range(12):
            before = perf_counter()
            response = await clients[worker % 2].get("/api/v1/conversations")
            samples.append((perf_counter() - before) * 1000)
            statuses[response.status_code] += 1
            assert response.headers["cache-control"] == "no-store"
            await asyncio.sleep(0.15)

    await asyncio.gather(*(requests(i) for i in range(4)))
    assert statuses == {200: 48}, statuses
    return timings(samples, perf_counter() - start) | {
        "concurrency": 4,
        "statuses": dict(statuses),
    }


async def test_messages(first, second, conversation_id: str) -> dict:
    samples = []
    start = perf_counter()
    for step in range(20):
        sender, recipient = (first, second) if step % 2 == 0 else (second, first)
        request_id, client_id = str(uuid4()), str(uuid4())
        before = perf_counter()
        await sender.send(
            json.dumps(
                {
                    "type": "message.send",
                    "request_id": request_id,
                    "payload": {
                        "conversation_id": conversation_id,
                        "client_message_id": client_id,
                        "content": f"Local verification {step + 1}",
                    },
                }
            )
        )
        ack = await receive(sender, "message.ack", request_id)
        delivered = await receive(recipient, "message.new")
        assert ack["message"] == delivered["message"]
        assert delivered["message"]["client_message_id"] == client_id
        samples.append((perf_counter() - before) * 1000)
        assert (await receive(sender, "message.new"))["message"] == delivered["message"]
    return timings(samples, perf_counter() - start) | {
        "connections": 2,
        "delivery": "ack_and_peer",
    }


async def run(base: str) -> None:
    options = {"base_url": base, "headers": {"Origin": base}, "timeout": 20}
    async with (
        httpx.AsyncClient(**options) as alice,
        httpx.AsyncClient(**options) as bob,
    ):
        await check_pwa(alice)
        await guest(alice)
        recipient = await guest(bob)
        result = await alice.post(
            "/api/v1/safety/requests",
            json={"user_id": recipient, "introduction": "Local load verification"},
        )
        assert result.status_code == 201, result.status_code
        request_id = result.json()["id"]
        accepted = await bob.post(f"/api/v1/safety/requests/{request_id}/accept")
        assert accepted.status_code == 200, accepted.status_code
        conversation = accepted.json()["conversation_id"]
        uri = "ws://" + urlsplit(base).netloc + "/ws"
        first, second = await asyncio.gather(protocols(alice), protocols(bob))
        async with (
            connect(uri, origin=base, subprotocols=first) as ws_a,
            connect(uri, origin=base, subprotocols=second) as ws_b,
        ):
            await asyncio.gather(
                receive(ws_a, "connection.ready"), receive(ws_b, "connection.ready")
            )
            http, ws = await asyncio.gather(
                test_http((alice, bob)), test_messages(ws_a, ws_b, conversation)
            )
        history = await bob.get(f"/api/v1/conversations/{conversation}/messages")
        assert history.status_code == 200 and len(history.json()["items"]) == 20
        print(
            json.dumps(
                {
                    "http": http,
                    "websocket": ws,
                    "persisted_messages": 20,
                    "pwa_smoke": True,
                }
            )
        )


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--port", type=int, default=8080)
    options = parser.parse_args()
    if not 1 <= options.port <= 65535:
        parser.error("Choose a valid local port")
    asyncio.run(run(f"http://localhost:{options.port}"))


if __name__ == "__main__":
    main()
