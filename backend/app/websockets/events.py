from typing import Literal
from uuid import UUID

from pydantic import BaseModel

EventName = Literal[
    "connection.ready",
    "message.ack",
    "message.new",
    "message.read",
    "conversation.updated",
    "conversation.lifecycle",
    "requests.updated",
    "relationship.updated",
    "presence.updated",
    "typing.updated",
    "error",
    "pong",
]


class ServerEvent(BaseModel):
    type: EventName
    request_id: UUID | None = None
    payload: dict


def event(name: EventName, payload: dict, request_id: UUID | None = None) -> str:
    return ServerEvent(
        type=name, request_id=request_id, payload=payload
    ).model_dump_json()
