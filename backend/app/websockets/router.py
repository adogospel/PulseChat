import asyncio
import logging
from collections import deque
from datetime import UTC, datetime
from time import monotonic
from typing import Annotated

from fastapi import APIRouter, Depends, WebSocket, WebSocketDisconnect
from pydantic import ValidationError
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import async_sessionmaker

from app.core import metrics
from app.core.config import settings
from app.core.exceptions import (
    ContactRestricted,
    ConversationReadOnly,
    ConversationUnavailable,
    IdempotencyConflict,
    InvalidReadCursor,
    InvalidReplyTarget,
    SessionInactive,
)
from app.db.session import AsyncSessionLocal
from app.schemas.websocket import client_event
from app.services.abuse import MessageRestricted, suspend_sender
from app.websockets.events import event
from app.websockets.handlers import handle, require_active
from app.websockets.manager import (
    HEARTBEAT_SECONDS,
    IDLE_SECONDS,
    MAX_FRAME_BYTES,
    Connection,
    manager,
)
from app.websockets.security import PROTOCOL, tickets

router = APIRouter()
logger = logging.getLogger(__name__)
ERROR_CODES = {
    ConversationReadOnly: (
        "conversation_read_only",
        "This conversation is closed or expired",
    ),
    ContactRestricted: ("contact_restricted", "This conversation is read-only"),
    ConversationUnavailable: ("conversation_not_found", "Conversation not found"),
    IdempotencyConflict: ("idempotency_conflict", "Client message ID is already used"),
    InvalidReadCursor: ("invalid_read_cursor", "Message is outside this conversation"),
    InvalidReplyTarget: (
        "invalid_reply_target",
        "Reply target is outside this conversation",
    ),
}


def websocket_sessions() -> async_sessionmaker:
    return AsyncSessionLocal


async def receiver(socket: WebSocket, connection: Connection, sessions) -> int:
    attempts: deque[float] = deque()
    while True:
        deadline = (connection.authenticated_until - datetime.now(UTC)).total_seconds()
        if deadline <= 0:
            return 4401
        try:
            async with asyncio.timeout(min(IDLE_SECONDS, deadline)):
                frame = await socket.receive()
        except TimeoutError:
            return 4401 if datetime.now(UTC) >= connection.authenticated_until else 4408
        if frame["type"] == "websocket.disconnect":
            return 1000
        raw = frame.get("text")
        if raw is None:
            return 1003
        if len(raw.encode()) > MAX_FRAME_BYTES:
            return 1009
        now = monotonic()
        while attempts and attempts[0] <= now - 10:
            attempts.popleft()
        if len(attempts) >= 80:
            return 4429
        attempts.append(now)
        try:
            message = client_event.validate_json(raw)
        except ValidationError:
            metrics.websocket_error()
            connection.push(
                event("error", {"code": "invalid_event", "message": "Invalid event"})
            )
            continue
        try:
            await handle(connection, message, sessions)
        except SessionInactive:
            return 4401
        except MessageRestricted as restricted:
            metrics.websocket_error()
            if restricted.suspend:
                async with sessions.begin() as db:
                    await suspend_sender(db, connection.user_id)
            connection.push(
                event(
                    "error",
                    {
                        "code": "message_cooldown",
                        "message": (
                            f"Wait {restricted.retry_after} seconds "
                            "before sending another message."
                        ),
                        "retry_after": restricted.retry_after,
                        "challenge_required": restricted.challenge,
                    },
                    message.request_id,
                )
            )
        except (
            ContactRestricted,
            ConversationReadOnly,
            ConversationUnavailable,
            IdempotencyConflict,
            InvalidReadCursor,
            InvalidReplyTarget,
        ) as failure:
            metrics.websocket_error()
            code, detail = ERROR_CODES[type(failure)]
            connection.push(
                event("error", {"code": code, "message": detail}, message.request_id)
            )
        except SQLAlchemyError:
            metrics.websocket_error()
            logger.error('{"event":"websocket_database_error"}')
            connection.push(
                event(
                    "error",
                    {
                        "code": "temporarily_unavailable",
                        "message": "Operation temporarily unavailable",
                    },
                    message.request_id,
                )
            )


async def sender(socket: WebSocket, connection: Connection) -> int:
    while True:
        frame = await connection.queue.get()
        try:
            async with asyncio.timeout(5):
                await socket.send_text(frame)
        except TimeoutError:
            return 4410


async def overflowed(connection: Connection) -> int:
    await connection.overflow.wait()
    return 4410


async def revoked(connection: Connection) -> int:
    await connection.revoked.wait()
    return 4401


@router.websocket("/ws")
async def websocket(
    socket: WebSocket,
    sessions: Annotated[async_sessionmaker, Depends(websocket_sessions)],
):
    protocols = socket.scope.get("subprotocols", [])
    if (
        socket.headers.getlist("origin") != [settings.FRONTEND_ORIGIN]
        or len(protocols) != 2
        or protocols[0] != PROTOCOL
        or not protocols[1].startswith("ticket.")
    ):
        metrics.websocket_error()
        await socket.close(code=1008)
        return
    ticket = tickets.consume(protocols[1][7:])
    if ticket is None:
        metrics.websocket_error()
        await socket.close(code=1008)
        return
    try:
        async with sessions() as db:
            await require_active(db, ticket.user_id, ticket.session_id)
    except (SessionInactive, SQLAlchemyError):
        metrics.websocket_error()
        await socket.close(code=1008)
        return

    connection = Connection(
        ticket.user_id, ticket.authenticated_until, ticket.session_id
    )
    await socket.accept(subprotocol=PROTOCOL)
    connection.push(
        event(
            "connection.ready",
            {
                "heartbeat_interval_ms": HEARTBEAT_SECONDS * 1000,
                "authenticated_until": ticket.authenticated_until,
            },
        )
    )
    tasks = set()
    code = 1011
    try:
        if not await manager.add(connection, sessions):
            code = 4429
            return
        async with sessions() as db:
            await require_active(db, connection.user_id, connection.session_id)
        tasks = {
            asyncio.create_task(receiver(socket, connection, sessions)),
            asyncio.create_task(sender(socket, connection)),
            asyncio.create_task(overflowed(connection)),
            asyncio.create_task(revoked(connection)),
        }
        done, _ = await asyncio.wait(tasks, return_when=asyncio.FIRST_COMPLETED)
        code = max(task.result() for task in done)
    except SessionInactive:
        code = 4401
    except (WebSocketDisconnect, OSError, RuntimeError):
        code = 1000
    except SQLAlchemyError:
        logger.error("Database operation failed while joining a WebSocket")
    finally:
        if code in {1003, 1009, 1011, 4408, 4410, 4429}:
            metrics.websocket_error()
        for task in tasks:
            task.cancel()
        if tasks:
            await asyncio.gather(*tasks, return_exceptions=True)
        try:
            await manager.remove(connection, sessions)
        except SQLAlchemyError:
            logger.error("Database operation failed while leaving a WebSocket")
        try:
            await socket.close(code=code)
        except (RuntimeError, OSError, WebSocketDisconnect):
            pass
