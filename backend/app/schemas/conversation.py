from datetime import datetime
from uuid import UUID

from pydantic import BaseModel, ConfigDict

from app.schemas.lifecycle import Mode, State
from app.schemas.message import MessageView


class CreateConversation(BaseModel):
    model_config = ConfigDict(extra="forbid")

    user_id: UUID


class DirectoryUser(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: UUID
    username: str
    display_name: str
    avatar_url: str | None


class ConversationPeer(DirectoryUser):
    online: bool
    last_seen_at: datetime | None


class ConversationView(BaseModel):
    id: UUID
    created_at: datetime
    peer: ConversationPeer
    can_message: bool = True
    state: State = "active"
    retention_mode: Mode = "permanent"
    expires_at: datetime | None = None
    closed_at: datetime | None = None
    server_time: datetime
    archived: bool = False
    hidden_through: str | None = None
    requests_muted: bool = False
    last_message: MessageView | None
    unread_count: int
    last_read_message_id: str | None
    peer_last_read_message_id: str | None


class ConversationPage(BaseModel):
    items: list[ConversationView]
    next_cursor: UUID | None
