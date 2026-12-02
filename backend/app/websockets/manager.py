import asyncio
from dataclasses import dataclass, field
from datetime import datetime
from time import monotonic
from uuid import UUID

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.config import settings
from app.services.presence_service import update_presence
from app.websockets.events import event

TYPING_SECONDS = 6
HEARTBEAT_SECONDS = 15
IDLE_SECONDS = 45
MAX_FRAME_BYTES = 65536


@dataclass(eq=False)
class Connection:
    user_id: UUID
    authenticated_until: datetime
    session_id: UUID
    queue: asyncio.Queue[str] = field(default_factory=lambda: asyncio.Queue(maxsize=64))
    overflow: asyncio.Event = field(default_factory=asyncio.Event)
    revoked: asyncio.Event = field(default_factory=asyncio.Event)
    typing: dict[UUID, tuple[UUID, float]] = field(default_factory=dict)

    def push(self, frame: str) -> None:
        try:
            self.queue.put_nowait(frame)
        except asyncio.QueueFull:
            self.overflow.set()


class ConnectionManager:
    def __init__(self):
        self.clients: dict[UUID, set[Connection]] = {}
        self._presence_locks = [asyncio.Lock() for _ in range(64)]
        self._conversation_locks = [asyncio.Lock() for _ in range(128)]
        self._size = 0

    def conversation_lock(self, conversation_id: UUID) -> asyncio.Lock:
        return self._conversation_locks[
            conversation_id.int % len(self._conversation_locks)
        ]

    def is_online(self, user_id: UUID) -> bool:
        return bool(self.clients.get(user_id))

    @property
    def connection_count(self) -> int:
        return self._size

    def publish(self, user_id: UUID, frame: str) -> None:
        for connection in self.clients.get(user_id, ()):
            if not connection.revoked.is_set():
                connection.push(frame)

    def revoke(self, user_id: UUID, sessions: set[UUID]) -> None:
        for connection in self.clients.get(user_id, ()):
            if connection.session_id in sessions:
                connection.revoked.set()

    def _publish_presence(self, user_id, peers, online, last_seen_at) -> None:
        frame = event(
            "presence.updated",
            {
                "user_id": user_id,
                "online": online,
                "last_seen_at": last_seen_at,
            },
        )
        for peer in peers:
            self.publish(peer, frame)

    async def add(self, connection: Connection, sessions: async_sessionmaker) -> bool:
        user_id = connection.user_id
        async with self._presence_locks[user_id.int % len(self._presence_locks)]:
            connections = self.clients.get(user_id, set())
            if len(connections) >= settings.SOCKET_LIMIT or self._size >= 1024:
                return False
            first = not connections
            self.clients[user_id] = connections
            connections.add(connection)
            self._size += 1
            if first:
                try:
                    async with sessions.begin() as db:
                        peers, last_seen, shown_online = await update_presence(
                            db, user_id, online=True
                        )
                except BaseException:
                    del self.clients[user_id]
                    self._size -= 1
                    raise
                self._publish_presence(user_id, peers, shown_online, last_seen)
            return True

    async def remove(
        self, connection: Connection, sessions: async_sessionmaker
    ) -> None:
        user_id = connection.user_id
        async with self._presence_locks[user_id.int % len(self._presence_locks)]:
            connections = self.clients.get(user_id)
            if not connections or connection not in connections:
                return
            for conversation_id in tuple(connection.typing):
                self.set_typing(connection, conversation_id, None)
            connections.remove(connection)
            self._size -= 1
            if not connections:
                del self.clients[user_id]
                async with sessions.begin() as db:
                    peers, last_seen, shown_online = await update_presence(
                        db, user_id, online=False
                    )
                self._publish_presence(user_id, peers, shown_online, last_seen)

    def set_typing(
        self, connection: Connection, conversation_id: UUID, peer: UUID | None
    ):
        connections = self.clients.get(connection.user_id, ())
        before = any(conversation_id in client.typing for client in connections)
        old = connection.typing.get(conversation_id)
        if peer is not None:
            if len(connection.typing) >= 32 and old is None:
                return
            connection.typing[conversation_id] = (peer, monotonic() + TYPING_SECONDS)
        elif old:
            del connection.typing[conversation_id]
            peer = old[0]
        after = any(conversation_id in client.typing for client in connections)
        if peer is not None and before != after:
            self.publish(
                peer,
                event(
                    "typing.updated",
                    {
                        "conversation_id": conversation_id,
                        "user_id": connection.user_id,
                        "is_typing": after,
                    },
                ),
            )

    def expire_typing(self, now: float) -> None:
        for connections in self.clients.values():
            for connection in connections:
                for conversation_id, (_, deadline) in tuple(connection.typing.items()):
                    if deadline <= now:
                        self.set_typing(connection, conversation_id, None)

    async def run_typing_expiry(self) -> None:
        while True:
            await asyncio.sleep(1)
            self.expire_typing(monotonic())


manager = ConnectionManager()
