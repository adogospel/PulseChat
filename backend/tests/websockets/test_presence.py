import pytest

from app.websockets.manager import manager
from tests.integration.test_conversations import BASE, new_user, open_chat

pytestmark = pytest.mark.asyncio


async def test_presence_and_typing_track_each_tab(client, sockets, ticket_for):
    alice, auth = await new_user(client)
    bob, bob_auth = await new_user(client)
    chat = (await open_chat(client, bob, auth)).json()["id"]

    async with sockets(await ticket_for(bob_auth)) as peer:
        async with sockets(await ticket_for(auth)) as first:
            online = await peer.receive("presence.updated")
            assert online["user_id"] == alice["id"] and online["online"] is True
            async with sockets(await ticket_for(auth)) as second:
                with pytest.raises(TimeoutError):
                    await peer.receive("presence.updated", timeout=0.1)
                await first.send("typing.start", {"conversation_id": chat})
                assert (await peer.receive("typing.updated"))["is_typing"] is True
                await second.send("typing.start", {"conversation_id": chat})
                barrier = await second.send("ping", {})
                await second.receive("pong", barrier)
                await first.send("typing.stop", {"conversation_id": chat})
                barrier = await first.send("ping", {})
                await first.receive("pong", barrier)
                with pytest.raises(TimeoutError):
                    await peer.receive("typing.updated", timeout=0.1)

                manager.expire_typing(float("inf"))
                assert (await peer.receive("typing.updated"))["is_typing"] is False
            with pytest.raises(TimeoutError):
                await peer.receive("presence.updated", timeout=0.1)
        offline = await peer.receive("presence.updated")
        assert offline["user_id"] == alice["id"] and offline["online"] is False
        assert offline["last_seen_at"]
        summary = (
            await client.get(f"{BASE}/conversations/{chat}", headers=bob_auth)
        ).json()
        assert summary["peer"]["online"] is False
        assert summary["peer"]["last_seen_at"] == offline["last_seen_at"]
