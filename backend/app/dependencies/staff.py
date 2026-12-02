from typing import Annotated

from fastapi import Depends, HTTPException, Request

from app.dependencies.database import Database
from app.models import User
from app.services.staff_auth import cookie_name, session_user


async def current_staff(db: Database, request: Request) -> User:
    user = await session_user(db, request.cookies.get(cookie_name()))
    if user is None:
        raise HTTPException(401, "Staff sign-in required")
    return user


Staff = Annotated[User, Depends(current_staff)]


def current_admin(user: Staff) -> User:
    if user.role != "admin":
        raise HTTPException(403, "Administrator role required")
    return user


Admin = Annotated[User, Depends(current_admin)]
