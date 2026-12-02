from fastapi import APIRouter, Depends, Request

from app.dependencies.auth import CurrentUser, VerifiedIdentity, require_frontend_origin
from app.dependencies.database import Database
from app.middleware.rate_limit import AttemptLimit
from app.schemas.push import ActivityInput, PushPreferences, PushSettings, SubscribePush
from app.services import product_analytics, pulse_push
from app.services.abuse import budget

router = APIRouter(prefix="/push", tags=["PulsePush"])
origin = [Depends(require_frontend_origin)]
devices = AttemptLimit(15)
activity = AttemptLimit(30)


@router.get("", response_model=PushSettings)
async def get_settings(user: CurrentUser, identity: VerifiedIdentity, db: Database):
    return await pulse_push.get_settings(db, user.id, identity.session_id)


@router.post("/subscription", dependencies=origin, status_code=204)
async def subscribe(
    data: SubscribePush, user: CurrentUser, identity: VerifiedIdentity, db: Database
):
    budget(devices, str(user.id))
    await pulse_push.subscribe(db, user.id, identity.session_id, data)


@router.post("/unsubscribe", dependencies=origin, status_code=204)
async def unsubscribe(user: CurrentUser, identity: VerifiedIdentity, db: Database):
    await pulse_push.unsubscribe(db, user.id, identity.session_id)


@router.patch("/preferences", dependencies=origin, response_model=PushPreferences)
async def preferences(data: PushPreferences, user: CurrentUser, db: Database):
    budget(devices, str(user.id))
    return await pulse_push.set_preferences(db, user.id, data)


@router.post("/activity", dependencies=origin, status_code=204)
async def record_activity(
    data: ActivityInput, request: Request, user: CurrentUser, db: Database
):
    budget(activity, str(user.id))
    if request.headers.get("sec-gpc") != "1":
        await product_analytics.record_activity(db, user.id, data.kind)
        await db.commit()
