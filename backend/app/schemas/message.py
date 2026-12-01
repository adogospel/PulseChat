from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    BeforeValidator,
    ConfigDict,
    StringConstraints,
)

from app.schemas.user import database_text


def bigint_cursor(value: str) -> str:
    if int(value) > 2**63 - 1:
        raise ValueError("Invalid message cursor")
    return value


MessageCursor = Annotated[
    str, StringConstraints(pattern=r"^[1-9][0-9]{0,18}$"), AfterValidator(bigint_cursor)
]
AfterMessageCursor = Annotated[
    str,
    StringConstraints(pattern=r"^(0|[1-9][0-9]{0,18})$"),
    AfterValidator(bigint_cursor),
]


def nonblank(value: str) -> str:
    if not value.strip():
        raise ValueError("Message content cannot be blank")
    return database_text(value)


class MessageView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: Annotated[str, BeforeValidator(str)]
    conversation_id: UUID
    sender_id: UUID
    client_message_id: UUID
    content: str
    created_at: datetime


class MessagePage(BaseModel):
    items: list[MessageView]
    next_cursor: str | None


class SendMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID
    client_message_id: UUID
    content: Annotated[
        str, StringConstraints(min_length=1, max_length=4000), AfterValidator(nonblank)
    ]


class ReadMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    conversation_id: UUID
    message_id: MessageCursor
