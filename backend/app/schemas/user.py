from datetime import datetime
from typing import Annotated
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    StringConstraints,
    field_validator,
)


def database_text(value: str) -> str:
    if "\x00" in value:
        raise ValueError("Null characters are not allowed")
    value.encode("utf-8")
    return value


DisplayName = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=2, max_length=80),
    AfterValidator(database_text),
]
Bio = Annotated[
    str,
    StringConstraints(strip_whitespace=True, max_length=160),
    AfterValidator(database_text),
]


class PublicUser(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    pulse_id: str
    email: str | None
    display_name: str
    bio: str | None
    avatar_url: str | None
    is_active: bool
    last_seen_at: datetime | None
    created_at: datetime
    updated_at: datetime


class ProfileUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    display_name: DisplayName | None = None
    bio: Bio | None = None

    @field_validator("display_name")
    @classmethod
    def require_name_when_present(cls, value: str | None) -> str:
        if value is None:
            raise ValueError("Display name cannot be null")
        return value
