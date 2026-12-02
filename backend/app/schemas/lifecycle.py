from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, model_validator

Mode = Literal["permanent", "closing", "ephemeral"]
State = Literal["active", "closed", "expired"]


class Terms(BaseModel):
    model_config = ConfigDict(extra="forbid")

    mode: Mode = "permanent"
    seconds: Literal[900, 3600, 86400, 604800, 2592000] | None = None
    until: AwareDatetime | None = None

    @model_validator(mode="after")
    def validate_duration(self):
        count = int(self.seconds is not None) + int(self.until is not None)
        if count != (0 if self.mode == "permanent" else 1):
            raise ValueError("Choose one deadline for a temporary conversation")
        return self


class OfferInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    terms: Terms
    reopen: bool = False


class OfferView(BaseModel):
    id: UUID
    proposer_id: UUID
    terms: Terms
    reopen: bool
    expires_at: datetime


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["accept", "reject", "cancel"]


class Preference(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)

    enabled: bool
