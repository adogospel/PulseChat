from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query

from app.core.exceptions import ConversationUnavailable
from app.dependencies.auth import CurrentUser
from app.dependencies.database import Database
from app.schemas.message import AfterMessageCursor, MessageCursor, MessagePage
from app.services.message_service import history

router = APIRouter(prefix="/conversations", tags=["messages"])


@router.get("/{conversation_id}/messages", response_model=MessagePage)
async def list_messages(
    conversation_id: UUID,
    user: CurrentUser,
    db: Database,
    before: Annotated[MessageCursor | None, Query()] = None,
    after: Annotated[AfterMessageCursor | None, Query()] = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
):
    if before is not None and after is not None:
        raise HTTPException(422, "Use one message cursor")
    try:
        return await history(db, user.id, conversation_id, before, after, limit)
    except ConversationUnavailable:
        raise HTTPException(404, "Conversation not found") from None
