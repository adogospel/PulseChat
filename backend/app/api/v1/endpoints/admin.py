from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy import select, text

from app.core import metrics
from app.core.config import settings
from app.dependencies.auth import require_frontend_origin
from app.dependencies.database import Database
from app.dependencies.staff import Admin, Staff
from app.models import AuditEvent, Report
from app.schemas.administration import (
    DataDecision,
    ReportDecision,
    ReportState,
    SanctionInput,
    StaffLogin,
    StaffView,
)
from app.services import moderation, staff_auth
from app.services.product_analytics import dashboard
from app.websockets.manager import manager

router = APIRouter(prefix="/admin", tags=["staff"])
origin = [Depends(require_frontend_origin)]
Offset = Annotated[int, Query(ge=0, le=9990)]


@router.post("/login", dependencies=origin, response_model=StaffView)
async def login(data: StaffLogin, request: Request, response: Response, db: Database):
    user, raw = await staff_auth.authenticate(
        db, request, data.username, data.password, data.code
    )
    response.set_cookie(
        staff_auth.cookie_name(),
        raw,
        httponly=True,
        samesite="strict",
        secure=settings.FRONTEND_ORIGIN.startswith("https://"),
        path="/",
        max_age=staff_auth.SESSION_SECONDS,
    )
    return StaffView(id=user.id, username=user.username, role=user.role)


@router.get("/me", response_model=StaffView)
async def me(user: Staff):
    return StaffView(id=user.id, username=user.username, role=user.role)


@router.post("/logout", dependencies=origin, status_code=204)
async def logout(user: Staff, request: Request, response: Response, db: Database):
    await staff_auth.sign_out(db, user, request.cookies[staff_auth.cookie_name()])
    response.delete_cookie(
        staff_auth.cookie_name(),
        path="/",
        httponly=True,
        samesite="strict",
        secure=settings.FRONTEND_ORIGIN.startswith("https://"),
    )


@router.get("/overview")
async def overview(_staff: Staff, db: Database):
    return await moderation.overview(db)


@router.get("/users")
async def users(
    _staff: Staff,
    db: Database,
    q: Annotated[str, Query(max_length=80)] = "",
    offset: Offset = 0,
):
    if "\x00" in q:
        raise HTTPException(422, "Invalid search")
    return await moderation.user_page(db, q.strip(), offset)


@router.get("/users/{id}/activity")
async def user_activity(id: UUID, _staff: Staff, db: Database, offset: Offset = 0):
    return await moderation.user_activity(db, id, offset)


@router.get("/reports")
async def reports(
    _staff: Staff, db: Database, state: ReportState | None = None, offset: Offset = 0
):
    statement = moderation.report_query()
    if state:
        statement = statement.where(Report.state == state)
    return await moderation.page(db, statement, offset)


@router.post("/reports/{id}/evidence", dependencies=origin)
async def report_evidence(id: UUID, staff: Staff, db: Database):
    return await moderation.review_evidence(db, staff, id)


@router.patch("/reports/{id}", dependencies=origin, status_code=204)
async def report_decision(id: UUID, data: ReportDecision, staff: Staff, db: Database):
    await moderation.decide_report(db, staff, id, data.state)


@router.get("/sanctions")
async def sanctions(_staff: Staff, db: Database, offset: Offset = 0):
    return await moderation.page(db, moderation.sanction_query(), offset)


@router.post("/users/{id}/sanctions", dependencies=origin, status_code=201)
async def sanction(id: UUID, data: SanctionInput, staff: Staff, db: Database):
    return {"id": await moderation.sanction(db, staff, id, data)}


@router.post("/sanctions/{id}/revoke", dependencies=origin, status_code=204)
async def revoke_sanction(id: UUID, staff: Staff, db: Database):
    await moderation.revoke_sanction(db, staff, id)


@router.get("/events/{category}")
async def events(
    category: Literal["security", "audit"],
    _admin: Admin,
    db: Database,
    offset: Offset = 0,
):
    statement = (
        select(
            AuditEvent.id,
            AuditEvent.actor_id,
            AuditEvent.target_id,
            AuditEvent.action,
            AuditEvent.created_at,
        )
        .where(AuditEvent.category == category)
        .order_by(AuditEvent.id.desc())
    )
    return await moderation.page(db, statement, offset)


@router.get("/system")
async def system(_staff: Staff, db: Database):
    await db.execute(text("SELECT 1"))
    return {
        "fastapi": "healthy",
        "postgres": "connected",
        "websockets": manager.connection_count,
        **metrics.snapshot(),
    }


@router.get("/adoption")
async def adoption(_admin: Admin, db: Database):
    return await dashboard(db)


@router.get("/data")
async def data_requests(_admin: Admin, db: Database, offset: Offset = 0):
    return await moderation.page(db, moderation.data_query(), offset)


@router.patch("/data/{id}", dependencies=origin, status_code=204)
async def data_decision(id: UUID, data: DataDecision, admin: Admin, db: Database):
    await moderation.decide_data(db, admin, id, data.resolution)
