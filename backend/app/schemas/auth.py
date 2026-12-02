from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import (
    AfterValidator,
    BaseModel,
    ConfigDict,
    EmailStr,
    Field,
    StringConstraints,
    TypeAdapter,
    ValidationError,
    field_validator,
)

from app.schemas.user import DisplayName, PublicUser, database_text

Username = Annotated[
    str, StringConstraints(min_length=3, max_length=30, pattern=r"^[a-z0-9_.]+$")
]
Password = Annotated[str, StringConstraints(min_length=8, max_length=128)]
email_adapter = TypeAdapter(EmailStr)


class GuestInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    username: Username

    @field_validator("username", mode="before")
    @classmethod
    def normalize_username(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class PseudonymousInput(GuestInput):
    challenge: (
        Annotated[str, StringConstraints(min_length=1, max_length=2048)] | None
    ) = None


class RegisterInput(GuestInput):
    email: Annotated[EmailStr, Field(max_length=254)]
    display_name: DisplayName
    password: Password

    @field_validator("email", mode="before")
    @classmethod
    def normalize_identifier(cls, value):
        return value.strip().lower() if isinstance(value, str) else value


class LoginInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    identifier: Annotated[
        str,
        StringConstraints(min_length=3, max_length=254),
        AfterValidator(database_text),
    ]
    password: Password

    @field_validator("identifier", mode="before")
    @classmethod
    def normalize_identifier(cls, value):
        return value.strip().lower() if isinstance(value, str) else value

    @field_validator("identifier")
    @classmethod
    def canonicalize_email(cls, value: str) -> str:
        if "@" in value:
            try:
                return email_adapter.validate_python(value)
            except ValidationError:
                pass
        return value


class AuthSession(BaseModel):
    access_token: str
    token_type: Literal["bearer"] = "bearer"
    user: PublicUser


class RecoveryInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    key: Annotated[str, StringConstraints(pattern=r"^pr_[A-Za-z0-9_-]{43}$")]


class RecoveryKey(BaseModel):
    key: str


class RecoveredSession(AuthSession):
    recovery_key: str


class DeviceSession(BaseModel):
    id: UUID
    device_name: str | None
    last_refreshed_at: datetime
    current: bool
