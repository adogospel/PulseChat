from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints

from app.schemas.conversation import DirectoryUser
from app.schemas.lifecycle import Terms
from app.schemas.safety import Challenge


class LinkInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    terms: Terms
    challenge: Challenge | None = None


class LinkToken(BaseModel):
    model_config = ConfigDict(extra="forbid")

    token: Annotated[str, StringConstraints(pattern=r"^[A-Za-z0-9_-]{43}$")]


class LinkView(BaseModel):
    id: UUID
    terms: Terms
    expires_at: datetime


class NewLink(LinkView):
    token: str


class LinkPreview(LinkView):
    sender: DirectoryUser
