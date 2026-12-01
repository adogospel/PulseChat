from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, HTTPException, Query, Response

from app.core.exceptions import ConversationUnavailable, InvalidPeer
from app.dependencies.auth import CurrentUser
from app.dependencies.database import Database
from app.schemas.conversation import (
    ConversationPage,
    ConversationView,
    CreateConversation,
)
from app.services.conversation_service import (
    get_conversation,
    list_conversations,
    open_conversation,
)
from app.websockets.events import event
from app.websockets.manager import manager

router = APIRouter(prefix="/conversations", tags=["conversations"])


@router.post("", response_model=ConversationView, status_code=201)
async def create(
    data: CreateConversation, user: CurrentUser, db: Database, response: Response
):
    try:
        mine, theirs = await open_conversation(
            db, user.id, data.user_id, manager.is_online
        )
    except InvalidPeer:
        raise HTTPException(404, "Recipient unavailable") from None
    if theirs is None:
        response.status_code = 200
    else:
        for target, view in ((user.id, mine), (data.user_id, theirs)):
            manager.publish(
                target,
                event("conversation.updated", {"conversation": view.model_dump()}),
            )
    return mine


@router.get("", response_model=ConversationPage)
async def list_mine(
    user: CurrentUser,
    db: Database,
    after: UUID | None = None,
    limit: Annotated[int, Query(ge=1, le=100)] = 30,
):
    return await list_conversations(
        db, user.id, manager.is_online, after=after, limit=limit
    )


@router.get("/{conversation_id}", response_model=ConversationView)
async def detail(conversation_id: UUID, user: CurrentUser, db: Database):
    try:
        return await get_conversation(db, user.id, conversation_id, manager.is_online)
    except ConversationUnavailable:
        raise HTTPException(404, "Conversation not found") from None
