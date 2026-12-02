import logging
from datetime import UTC, datetime, timedelta
from uuid import UUID

from sqlalchemy import and_, distinct, exists, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession

from app.models import (
    Message,
    ProductActivity,
    PushDailyCount,
    PushPreference,
    PushSubscription,
    User,
)


async def record_activity(db: AsyncSession, user_id: UUID, kind: str) -> None:
    try:
        async with db.begin_nested():
            enabled = await db.scalar(
                select(PushPreference.analytics)
                .where(PushPreference.user_id == user_id)
                .with_for_update()
            )
            if enabled:
                await db.execute(
                    insert(ProductActivity)
                    .values(user_id=user_id, day=datetime.now(UTC).date(), kind=kind)
                    .on_conflict_do_nothing()
                )
    except SQLAlchemyError:
        logging.getLogger(__name__).warning("Could not record adoption activity")


async def record_reply(
    db: AsyncSession, writer: UUID, peer: UUID, conversation: UUID
) -> None:
    try:
        async with db.begin_nested():
            await db.execute(
                update(PushPreference)
                .where(
                    PushPreference.user_id.in_((writer, peer)),
                    PushPreference.analytics.is_(True),
                    PushPreference.first_response_on.is_(None),
                    exists().where(
                        Message.conversation_id == conversation,
                        Message.sender_id == peer,
                    ),
                )
                .values(first_response_on=datetime.now(UTC).date())
            )
    except SQLAlchemyError:
        logging.getLogger(__name__).warning("Could not record first response")


async def dashboard(db: AsyncSession) -> dict:
    today = datetime.now(UTC).date()
    since = today - timedelta(days=29)
    created_on = func.date(func.timezone("UTC", User.created_at))
    identities = await db.scalar(
        select(func.count()).select_from(User).where(created_on >= since)
    )
    totals = dict(
        (
            await db.execute(
                select(ProductActivity.kind, func.count())
                .where(ProductActivity.day >= since)
                .group_by(ProductActivity.kind)
            )
        ).all()
    )
    active = await db.scalar(
        select(func.count(distinct(ProductActivity.user_id))).where(
            ProductActivity.kind == "active", ProductActivity.day >= since
        )
    )
    retention = {}
    for days in (1, 7, 30):
        cohort_start = today - timedelta(days=34)
        # The current UTC day is incomplete and excluded from completed-day retention.
        eligible, returned = (
            await db.execute(
                select(func.count(User.id), func.count(ProductActivity.user_id))
                .join(
                    PushPreference,
                    and_(
                        PushPreference.user_id == User.id,
                        PushPreference.analytics.is_(True),
                        PushPreference.analytics_since <= created_on + days,
                    ),
                )
                .outerjoin(
                    ProductActivity,
                    and_(
                        ProductActivity.user_id == User.id,
                        ProductActivity.kind == "active",
                        ProductActivity.day == created_on + days,
                    ),
                )
                .where(
                    created_on.between(cohort_start, today - timedelta(days=days + 1))
                )
            )
        ).one()
        retention[str(days)] = {"eligible": eligible, "returned": returned}
    replies = await db.scalar(
        select(func.count())
        .select_from(PushPreference)
        .where(
            PushPreference.first_response_on >= since,
            PushPreference.analytics.is_(True),
        )
    )
    devices, subscribers = (
        await db.execute(
            select(
                func.count(), func.count(distinct(PushSubscription.user_id))
            ).select_from(PushSubscription)
        )
    ).one()
    delivery = dict(
        (
            await db.execute(
                select(PushDailyCount.outcome, func.sum(PushDailyCount.total))
                .where(PushDailyCount.day >= since)
                .group_by(PushDailyCount.outcome)
            )
        ).all()
    )
    return {
        "identities": identities,
        "active": active,
        "shares": totals.get("share", 0),
        "opens": totals.get("open", 0),
        "invitations": totals.get("accept", 0),
        "first_responses": replies,
        "devices": devices,
        "subscribers": subscribers,
        "activations": delivery.pop("activated", 0),
        "retention": retention,
        "delivery": delivery,
    }
