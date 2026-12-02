from datetime import datetime
from typing import Annotated, Literal
from uuid import UUID

from pydantic import AfterValidator, BaseModel, ConfigDict, Field, StringConstraints

from app.schemas.user import database_text

StaffRole = Literal["moderator", "admin"]
ReportState = Literal["pending", "reviewing", "resolved", "dismissed"]
SanctionKind = Literal["warning", "restriction", "suspension", "ban"]
DataKind = Literal["access", "erasure", "appeal"]
RequestText = Annotated[
    str,
    StringConstraints(strip_whitespace=True, min_length=1, max_length=500),
    AfterValidator(database_text),
]


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid")


class StaffLogin(Input):
    username: Annotated[
        str,
        StringConstraints(
            strip_whitespace=True,
            to_lower=True,
            min_length=3,
            max_length=30,
            pattern=r"^[a-z0-9_.]+$",
        ),
    ]
    password: Annotated[str, StringConstraints(min_length=1, max_length=128)]
    code: Annotated[str, StringConstraints(pattern=r"^[0-9]{6}$")]


class StaffView(BaseModel):
    id: UUID
    username: str
    role: StaffRole


class SanctionInput(Input):
    kind: SanctionKind
    reason: RequestText
    minutes: Annotated[int, Field(strict=True, ge=1, le=10080)] | None = None


class ReportDecision(Input):
    state: ReportState


class DataInput(Input):
    kind: DataKind
    description: RequestText | None = None


class DataDecision(Input):
    resolution: Literal["completed", "declined", "erase"]


class DataView(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    kind: DataKind
    created_at: datetime
    resolved_at: datetime | None
    resolution: str | None
