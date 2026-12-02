from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.lifecycle import Terms
from app.schemas.safety import Challenge, RequestMessage

LinkKind = Literal["contact", "invite"]


class LinkInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    terms: Terms
    challenge: Challenge | None = None
    expires_in_minutes: int = Field(default=1440, ge=15, le=10080, strict=True)


class LinkToken(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class LinkView(BaseModel):
    id: UUID
    terms: Terms
    expires_at: datetime
    created_at: datetime | None


class NewLink(LinkView):
    token: str


class PublicLinkToken(LinkToken):
    kind: LinkKind


class ContactLinkRequest(LinkToken, RequestMessage):
    pass


class CreateContactLink(BaseModel):
    model_config = ConfigDict(extra="forbid")

    challenge: Challenge | None = None


class ContactLinkView(BaseModel):
    id: UUID
    code: str
    created_at: datetime


class PublicSender(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    display_name: str
    username: str


class LinkPreview(LinkView):
    sender: PublicSender | None


class PublicLinkPreview(BaseModel):
    status: Literal["active", "expired", "revoked", "consumed", "invalid"]
    sender: PublicSender | None = None
    terms: Terms | None = None
