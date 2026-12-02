from fastapi import APIRouter

from app.api.v1.endpoints import (
    admin,
    auth,
    conversations,
    data,
    health,
    messages,
    safety,
    users,
)

router = APIRouter(prefix="/api/v1")
router.include_router(health.router)
router.include_router(auth.router)
router.include_router(users.router)
router.include_router(conversations.router)
router.include_router(messages.router)
router.include_router(safety.router)
router.include_router(admin.router)
router.include_router(data.router)
