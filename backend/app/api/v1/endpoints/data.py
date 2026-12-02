from typing import Annotated

from fastapi import APIRouter, Depends, Query
from sqlalchemy import select

from app.core.config import settings
from app.dependencies.auth import CurrentUser, require_frontend_origin
from app.dependencies.database import Database
from app.models import DataRequest, Sanction
from app.schemas.administration import DataInput, DataView
from app.services.moderation import request_data

router = APIRouter(prefix="/data", tags=["privacy"])


@router.get("/contact")
async def contact():
    return {"email": settings.SUPPORT_EMAIL or None}


@router.get("/requests", response_model=list[DataView])
async def requests(
    user: CurrentUser, db: Database, offset: Annotated[int, Query(ge=0, le=9990)] = 0
):
    return (
        await db.scalars(
            select(DataRequest)
            .where(DataRequest.user_id == user.id)
            .order_by(DataRequest.created_at.desc(), DataRequest.id)
            .offset(offset)
            .limit(30)
        )
    ).all()


@router.get("/notices")
async def notices(user: CurrentUser, db: Database):
    rows = (
        (
            await db.execute(
                select(
                    Sanction.id,
                    Sanction.kind,
                    Sanction.reason,
                    Sanction.created_at,
                    Sanction.expires_at,
                    Sanction.revoked_at,
                )
                .where(Sanction.user_id == user.id)
                .order_by(Sanction.created_at.desc(), Sanction.id)
                .limit(15)
            )
        )
        .mappings()
        .all()
    )
    return [dict(row) for row in rows]


@router.post(
    "/requests", status_code=204, dependencies=[Depends(require_frontend_origin)]
)
async def submit(data: DataInput, user: CurrentUser, db: Database):
    await request_data(db, user, data)
