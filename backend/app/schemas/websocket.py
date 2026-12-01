from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, TypeAdapter

from app.schemas.message import ReadMessage, SendMessage


class Envelope(BaseModel):
    model_config = ConfigDict(extra="forbid")

    request_id: UUID


class ConversationPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID


class EmptyPayload(BaseModel):
    model_config = ConfigDict(extra="forbid")


class SendEvent(Envelope):
    type: Literal["message.send"]
    payload: SendMessage


class ReadEvent(Envelope):
    type: Literal["message.read"]
    payload: ReadMessage


class TypingEvent(Envelope):
    type: Literal["typing.start", "typing.stop"]
    payload: ConversationPayload


class PingEvent(Envelope):
    type: Literal["ping"]
    payload: EmptyPayload


ClientEvent = Annotated[
    SendEvent | ReadEvent | TypingEvent | PingEvent, Field(discriminator="type")
]
client_event = TypeAdapter(ClientEvent)
