from uuid import UUID

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.exceptions import SessionInactive
from app.repositories.user_repository import find_user
from app.schemas.websocket import ClientEvent, PingEvent, ReadEvent, SendEvent
from app.services.conversation_service import get_conversation
from app.services.message_service import mark_read, send_message
from app.websockets.events import event
from app.websockets.manager import Connection, manager


async def require_active(db, user_id: UUID) -> None:
    user = await find_user(db, user_id)
    if user is None or not user.is_active:
        raise SessionInactive


async def handle(
    connection: Connection, message: ClientEvent, sessions: async_sessionmaker
):
    user_id = connection.user_id
    if isinstance(message, PingEvent):
        async with sessions() as db:
            await require_active(db, user_id)
        connection.push(event("pong", {}, message.request_id))
        return

    cid = message.payload.conversation_id
    async with manager.conversation_lock(cid):
        async with sessions.begin() as db:
            await require_active(db, user_id)
            if isinstance(message, SendEvent):
                stored, changed = await send_message(db, user_id, message.payload)
            elif isinstance(message, ReadEvent):
                cursor, changed = await mark_read(db, user_id, message.payload)
            else:
                changed = False
            mine = await get_conversation(db, user_id, cid, manager.is_online)
            peer = mine.peer.id
            theirs = (
                await get_conversation(db, peer, cid, manager.is_online)
                if changed
                else None
            )

        # The session has closed and committed before any frame is enqueued.
        if isinstance(message, SendEvent):
            payload = {"message": stored.model_dump(mode="json")}
            connection.push(event("message.ack", payload, message.request_id))
            if not changed:
                return
            frame = event("message.new", payload)
        elif isinstance(message, ReadEvent):
            payload = {"conversation_id": cid, "user_id": user_id, "message_id": cursor}
            connection.push(event("message.read", payload, message.request_id))
            if not changed:
                return
            # The initiating tab already has the correlated reply.
            frame = event("message.read", payload)
            for tab in manager.clients.get(user_id, ()):
                if tab is not connection:
                    tab.push(frame)
        else:
            manager.set_typing(
                connection, cid, peer if message.type == "typing.start" else None
            )
            return

        if isinstance(message, SendEvent):
            manager.publish(user_id, frame)
        manager.publish(peer, frame)
        manager.publish(
            user_id, event("conversation.updated", {"conversation": mine.model_dump()})
        )
        if theirs is not None:
            manager.publish(
                peer,
                event("conversation.updated", {"conversation": theirs.model_dump()}),
            )
