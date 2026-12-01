from datetime import datetime
from typing import Annotated

from fastapi import APIRouter, Cookie, Depends, HTTPException, Response

from app.core.config import settings
from app.core.exceptions import InvalidCredentials, InvalidSession, RegistrationConflict
from app.dependencies.auth import CurrentUser, VerifiedIdentity, require_frontend_origin
from app.dependencies.database import Database
from app.middleware.rate_limit import login_limit, register_limit
from app.schemas.auth import AuthSession, GuestInput, LoginInput, RegisterInput
from app.schemas.user import PublicUser
from app.services import auth_service
from app.websockets.security import tickets

router = APIRouter(prefix="/auth", tags=["auth"])
COOKIE_NAME = "pulsechat_refresh"
COOKIE_PATH = "/api/v1/auth"
RefreshCookie = Annotated[str | None, Cookie(alias=COOKIE_NAME)]
origin_check = Depends(require_frontend_origin)


@router.post("/ws-ticket", status_code=201, dependencies=[origin_check])
async def issue_ws_ticket(user: CurrentUser, identity: VerifiedIdentity):
    issued = tickets.issue(user.id, identity[1])
    if issued is None:
        raise HTTPException(
            status_code=429, detail="Too many pending WebSocket tickets"
        )
    token, expires_at = issued
    return {"ticket": token, "expires_at": expires_at}


def cookie_options() -> dict:
    return {
        "path": COOKIE_PATH,
        "httponly": True,
        "samesite": "strict",
        "secure": settings.FRONTEND_ORIGIN.startswith("https://"),
    }


def set_refresh_cookie(response: Response, raw: str, expires: datetime) -> None:
    response.set_cookie(COOKIE_NAME, raw, expires=expires, **cookie_options())


@router.post(
    "/register",
    status_code=201,
    response_model=PublicUser,
    dependencies=[origin_check, Depends(register_limit)],
)
async def register(data: RegisterInput, db: Database):
    try:
        return await auth_service.register(db, data)
    except RegistrationConflict:
        raise HTTPException(status_code=409, detail="Email or username already in use")


@router.post(
    "/guest", status_code=201, dependencies=[origin_check, Depends(register_limit)]
)
async def guest(data: GuestInput, db: Database, response: Response) -> AuthSession:
    try:
        session, raw, expires = await auth_service.create_guest(db, data)
    except RegistrationConflict:
        raise HTTPException(status_code=409, detail="Username already in use")
    set_refresh_cookie(response, raw, expires)
    return session


@router.post("/login", dependencies=[origin_check, Depends(login_limit)])
async def login(data: LoginInput, db: Database, response: Response) -> AuthSession:
    try:
        session, raw, expires = await auth_service.login(db, data)
    except InvalidCredentials:
        raise HTTPException(status_code=401, detail="Invalid credentials")
    set_refresh_cookie(response, raw, expires)
    return session


@router.post("/refresh", dependencies=[origin_check])
async def refresh(
    db: Database, response: Response, cookie: RefreshCookie = None
) -> AuthSession:
    try:
        session, raw, expires = await auth_service.refresh(db, cookie)
    except InvalidSession:
        # Avoid expiring a replacement cookie set by another in-flight request.
        raise HTTPException(status_code=401, detail="Invalid or expired session")
    set_refresh_cookie(response, raw, expires)
    return session


@router.post("/logout", status_code=204, dependencies=[origin_check])
async def logout(db: Database, response: Response, cookie: RefreshCookie = None):
    await auth_service.logout(db, cookie)
    response.delete_cookie(COOKIE_NAME, **cookie_options())


@router.get("/me", response_model=PublicUser)
async def me(user: CurrentUser):
    return user
