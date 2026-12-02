from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Cookie, Depends, HTTPException, Request, Response

from app.core.config import settings
from app.core.exceptions import InvalidCredentials, InvalidSession, RegistrationConflict
from app.dependencies.auth import CurrentUser, VerifiedIdentity, require_frontend_origin
from app.dependencies.database import Database
from app.middleware.rate_limit import (
    identity_change_limit,
    login_limit,
    recovery_limit,
    register_limit,
)
from app.schemas.auth import (
    AuthSession,
    DeviceSession,
    LoginInput,
    PseudonymousInput,
    RecoveredSession,
    RecoveryInput,
    RecoveryKey,
    RegisterInput,
)
from app.schemas.user import PublicUser
from app.services import auth_service
from app.services.abuse import budget_identity
from app.services.turnstile import verify_challenge
from app.websockets.security import tickets

router = APIRouter(prefix="/auth", tags=["auth"])
COOKIE_NAME = "pulsechat_refresh"
COOKIE_PATH = "/api/v1/auth"
RefreshCookie = Annotated[str | None, Cookie(alias=COOKIE_NAME)]
origin_check = Depends(require_frontend_origin)


@router.post("/ws-ticket", status_code=201, dependencies=[origin_check])
async def issue_ws_ticket(user: CurrentUser, identity: VerifiedIdentity):
    issued = tickets.issue(user.id, identity.session_id, identity.expires_at)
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


def device_name(request: Request) -> str | None:
    agent = request.headers.get("user-agent", "")[:512]
    browsers = (
        ("Edg", "Edge"),
        ("CriOS", "Chrome"),
        ("Chrome/", "Chrome"),
        ("Firefox/", "Firefox"),
        ("Safari/", "Safari"),
    )
    systems = ("Android", "iPhone", "iPad", "Windows", "Mac", "Linux")
    browser = next((label for match, label in browsers if match in agent), None)
    device = next((system for system in systems if system in agent), None)
    return " · ".join(filter(None, (browser, device))) or None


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


@router.post("/guest", status_code=201, dependencies=[origin_check])
async def guest(
    data: PseudonymousInput, db: Database, response: Response, request: Request
) -> RecoveredSession:
    budget_identity(request)
    await verify_challenge(data.challenge, "identity")
    try:
        session, raw, expires = await auth_service.create_guest(
            db, data, device_name(request)
        )
    except RegistrationConflict:
        raise HTTPException(status_code=409, detail="Username already in use")
    set_refresh_cookie(response, raw, expires)
    return session


@router.post("/login", dependencies=[origin_check, Depends(login_limit)])
async def login(
    data: LoginInput, db: Database, response: Response, request: Request
) -> AuthSession:
    try:
        session, raw, expires = await auth_service.login(db, data, device_name(request))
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


@router.get("/sessions", response_model=list[DeviceSession])
async def sessions(user: CurrentUser, identity: VerifiedIdentity, db: Database):
    return await auth_service.devices(db, user.id, identity.session_id)


@router.post("/sessions/revoke-others", status_code=204, dependencies=[origin_check])
async def revoke_others(user: CurrentUser, identity: VerifiedIdentity, db: Database):
    try:
        await auth_service.revoke_devices(db, user.id, identity.session_id)
    except InvalidSession:
        raise HTTPException(401, "Invalid session") from None


@router.post(
    "/sessions/{session_id}/revoke", status_code=204, dependencies=[origin_check]
)
async def revoke_device(
    session_id: UUID, user: CurrentUser, identity: VerifiedIdentity, db: Database
):
    if session_id == identity.session_id:
        raise HTTPException(400, "Sign out to end this session")
    try:
        await auth_service.revoke_devices(
            db, user.id, identity.session_id, target=session_id
        )
    except InvalidSession:
        raise HTTPException(401, "Invalid session") from None


@router.post(
    "/pulse-id/rotate",
    response_model=PublicUser,
    dependencies=[origin_check, Depends(identity_change_limit)],
)
async def rotate_pulse_id(user: CurrentUser, identity: VerifiedIdentity, db: Database):
    try:
        return await auth_service.rotate_pulse_id(db, user.id, identity.session_id)
    except InvalidSession:
        raise HTTPException(401, "Invalid session") from None


@router.post(
    "/recovery-key", dependencies=[origin_check, Depends(identity_change_limit)]
)
async def recovery_key(
    user: CurrentUser,
    identity: VerifiedIdentity,
    db: Database,
    cookie: RefreshCookie = None,
) -> RecoveryKey:
    try:
        return RecoveryKey(
            key=await auth_service.generate_recovery_key(
                db, user.id, identity.session_id, cookie
            )
        )
    except InvalidSession:
        raise HTTPException(
            403, "Use the browser that holds this pseudonymous session"
        ) from None


@router.post("/recover", dependencies=[origin_check, Depends(recovery_limit)])
async def recover(
    data: RecoveryInput, db: Database, request: Request, response: Response
) -> RecoveredSession:
    try:
        session, raw, expires = await auth_service.recover(
            db, data.key, device_name(request)
        )
    except InvalidCredentials:
        raise HTTPException(401, "Invalid recovery key") from None
    set_refresh_cookie(response, raw, expires)
    return session
