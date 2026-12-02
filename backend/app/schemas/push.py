from typing import Annotated, Literal

from cryptography.hazmat.primitives.asymmetric import ec
from pydantic import (
    AwareDatetime,
    BaseModel,
    ConfigDict,
    StringConstraints,
    field_validator,
)

from app.services.push_transport import decode, validate_endpoint


class PushKeys(BaseModel):
    model_config = ConfigDict(extra="forbid")

    p256dh: Annotated[str, StringConstraints(min_length=87, max_length=87)]
    auth: Annotated[str, StringConstraints(min_length=22, max_length=22)]

    @field_validator("p256dh")
    @classmethod
    def public_point(cls, value: str) -> str:
        ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), decode(value, 65))
        return value

    @field_validator("auth")
    @classmethod
    def auth_secret(cls, value: str) -> str:
        decode(value, 16)
        return value


class SubscribePush(BaseModel):
    model_config = ConfigDict(extra="forbid")

    endpoint: Annotated[str, StringConstraints(max_length=2100)]
    keys: PushKeys
    expires_at: AwareDatetime | None = None

    @field_validator("endpoint")
    @classmethod
    def destination(cls, value: str) -> str:
        return validate_endpoint(value)


class PushPreferences(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, from_attributes=True)

    messages: bool = True
    requests: bool = True
    expiry: bool = True
    security: bool = True
    analytics: bool = False


class PushSettings(BaseModel):
    public_key: str | None
    subscribed: bool
    preferences: PushPreferences


class ActivityInput(BaseModel):
    model_config = ConfigDict(extra="forbid")

    kind: Literal["active", "share"]
