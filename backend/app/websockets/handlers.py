from uuid import UUID

from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core.exceptions import SessionInactive
from app.repositories.token_repository import active_session
from app.schemas.websocket import (
    ClientEvent,
    PingEvent,
    SendEvent,
    TypingEvent,
)
from app.services.conversation_service import get_conversation, require_contact
from app.services.message_service import mark_read, send_message
from app.websockets.events import event
from app.websockets.manager import Connection, manager


async def require_active(db, user_id: UUID, session_id: UUID) -> None:
    if not await active_session(db, user_id, session_id):
        raise SessionInactive


async def handle(
    connection: Connection, message: ClientEvent, sessions: async_sessionmaker
):
    user_id = connection.user_id
    if isinstance(message, PingEvent):
        async with sessions() as db:
            await require_active(db, user_id, connection.session_id)
        connection.push(event("pong", {}, message.request_id))
        return

    cid = message.payload.conversation_id
    async with manager.conversation_lock(cid):
        if isinstance(message, TypingEvent):
            async with sessions() as db:
                await require_active(db, user_id, connection.session_id)
                peer = await require_contact(db, cid, user_id)
                manager.set_typing(
                    connection, cid, peer if message.type == "typing.start" else None
                )
            return

        mine = theirs = None
        async with sessions.begin() as db:
            await require_active(db, user_id, connection.session_id)
            if isinstance(message, SendEvent):
                stored, changed = await send_message(
                    db, user_id, message.payload, enforce_abuse=True
                )
            else:
                cursor, changed = await mark_read(db, user_id, message.payload)
            if changed:
                mine = await get_conversation(db, user_id, cid, manager.is_online)
                theirs = await get_conversation(
                    db, mine.peer.id, cid, manager.is_online
                )

        # The session has closed and committed before any frame is enqueued.
        if isinstance(message, SendEvent):
            if mine is not None and mine.state != "active":
                return
            payload = {"message": stored.model_dump(mode="json")}
            connection.push(event("message.ack", payload, message.request_id))
            if mine is None:
                return
            frame = event("message.new", payload)
        else:
            payload = {"conversation_id": cid, "user_id": user_id, "message_id": cursor}
            connection.push(event("message.read", payload, message.request_id))
            if mine is None:
                return
            # The initiating tab already has the correlated reply.
            frame = event("message.read", payload)
            for tab in manager.clients.get(user_id, ()):
                if tab is not connection:
                    tab.push(frame)
        if isinstance(message, SendEvent):
            manager.publish(user_id, frame)
        peer = mine.peer.id
        if (
            isinstance(message, SendEvent)
            and stored.reply
            and theirs
            and theirs.hidden_through
            and int(stored.reply.id) <= int(theirs.hidden_through)
        ):
            safe = stored.model_copy(update={"reply": None})
            manager.publish(
                peer, event("message.new", {"message": safe.model_dump(mode="json")})
            )
        else:
            manager.publish(peer, frame)
        manager.publish(
            user_id, event("conversation.updated", {"conversation": mine.model_dump()})
        )
        if theirs is not None:
            manager.publish(
                peer,
                event("conversation.updated", {"conversation": theirs.model_dump()}),
            )
