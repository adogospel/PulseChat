from typing import Annotated

from fastapi import Depends, HTTPException, Request
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.core.config import settings
from app.core.security import access_token_subject
from app.dependencies.database import Database
from app.models import User
from app.repositories.user_repository import find_user

bearer_scheme = HTTPBearer(auto_error=False)


async def current_user(
    db: Database,
    credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer_scheme)],
) -> User:
    subject = access_token_subject(credentials.credentials) if credentials else None
    user = await find_user(db, subject) if subject else None
    if user is None or not user.is_active:
        raise HTTPException(
            status_code=401,
            detail="Authentication required",
            headers={"WWW-Authenticate": "Bearer"},
        )
    return user


CurrentUser = Annotated[User, Depends(current_user)]


def require_frontend_origin(request: Request) -> None:
    if request.headers.getlist("origin") != [settings.FRONTEND_ORIGIN]:
        raise HTTPException(status_code=403, detail="Origin not allowed")
