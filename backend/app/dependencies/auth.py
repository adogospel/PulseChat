from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.security import AccessIdentity, access_token_identity
from app.dependencies.database import Database
from app.models import User
from app.repositories.token_repository import active_session
from app.repositories.user_repository import find_user

bearer_scheme = HTTPBearer(auto_error=False)
BearerCredentials = Annotated[
    HTTPAuthorizationCredentials | None, Depends(bearer_scheme)
]


def verified_identity(credentials: BearerCredentials) -> AccessIdentity:
    identity = access_token_identity(credentials.credentials) if credentials else None
    if identity is None:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return identity


VerifiedIdentity = Annotated[AccessIdentity, Depends(verified_identity)]


async def current_user(
    db: Database,
    identity: VerifiedIdentity,
) -> User:
    user = await find_user(db, identity.user_id)
    if (
        user is None
        or not user.can_access
        or not await active_session(db, identity.user_id, identity.session_id)
    ):
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(current_user)]


async def optional_user(db: Database, credentials: BearerCredentials) -> User | None:
    return (
        await current_user(db, verified_identity(credentials)) if credentials else None
    )


OptionalUser = Annotated[User | None, Depends(optional_user)]


def require_frontend_origin(request: Request) -> None:
    if request.headers.getlist("origin") != [settings.FRONTEND_ORIGIN]:
        raise HTTPException(status_code=403, detail="Origin not allowed")
