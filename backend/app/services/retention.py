from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, or_, select

from app.db.session import AsyncSessionLocal
from app.middleware.rate_limit import AttemptLimit
from app.models import AuditEvent, StaffSession

window = AttemptLimit(1)


async def security_event(action: str) -> None:
    if not window.consume(action):
        async with AsyncSessionLocal.begin() as database:
            database.add(AuditEvent(category="security", action=action))


async def prune() -> None:
    now = datetime.now(UTC)
    async with AsyncSessionLocal.begin() as database:
        events = (
            select(AuditEvent.id)
            .where(
                or_(
                    (AuditEvent.category == "security")
                    & (AuditEvent.created_at < now - timedelta(days=30)),
                    (AuditEvent.category == "audit")
                    & (AuditEvent.created_at < now - timedelta(days=180)),
                )
            )
            .order_by(AuditEvent.created_at)
            .limit(500)
        )
        await database.execute(delete(AuditEvent).where(AuditEvent.id.in_(events)))
        sessions = (
            select(StaffSession.digest).where(StaffSession.expires_at <= now).limit(500)
        )
        await database.execute(
            delete(StaffSession).where(StaffSession.digest.in_(sessions))
        )
