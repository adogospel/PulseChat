from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, StringConstraints

from app.schemas.conversation import DirectoryUser
from app.schemas.lifecycle import Terms
from app.schemas.user import database_text

Visibility = Literal["public", "private", "invisible"]
RequestState = Literal["pending", "accepted", "rejected", "cancelled", "expired"]
RequestAction = Literal["accept", "reject", "cancel"]
Challenge = Annotated[str, StringConstraints(min_length=1, max_length=2048)]


class Privacy(BaseModel):
    model_config = ConfigDict(extra="forbid", from_attributes=True, strict=True)

    visibility: Visibility
    allow_requests: bool
    share_online: bool
    share_last_seen: bool


class RequestMessage(BaseModel):
    model_config = ConfigDict(extra="forbid")

    introduction: Annotated[
        str,
        StringConstraints(strip_whitespace=True, min_length=1, max_length=300),
        AfterValidator(database_text),
    ]
    challenge: Challenge | None = None


class RequestInput(RequestMessage):
    user_id: UUID
    terms: Terms | None = None


class RequestView(BaseModel):
    id: UUID
    peer: DirectoryUser
    incoming: bool
    seen: bool
    introduction: str
    state: RequestState
    conversation_id: UUID | None
    created_at: datetime
    expires_at: datetime
    terms: Terms | None = None


class ReportInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    target_type: Literal["user", "message", "request"]
    target_ref: Annotated[
        str,
        StringConstraints(min_length=1, max_length=36),
        AfterValidator(database_text),
    ]
    category: Literal[
        "spam", "harassment", "impersonation", "threat", "inappropriate", "other"
    ]
    description: (
        Annotated[
            str,
            StringConstraints(strip_whitespace=True, max_length=500),
            AfterValidator(database_text),
        ]
        | None
    ) = None
    challenge: Challenge | None = None


class MessageChallenge(BaseModel):
    model_config = ConfigDict(extra="forbid")
    challenge: Challenge
