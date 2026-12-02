from datetime import UTC, datetime, timedelta

from sqlalchemy import delete, or_, select, update

from app.db.session import AsyncSessionLocal
from app.middleware.rate_limit import AttemptLimit
from app.models import AuditEvent, PulseLink, Report, RetentionOffer, StaffSession
from app.services.pulse_push import prune as prune_push

window = AttemptLimit(1)


async def security_event(action: str) -> None:
    if not window.consume(action):
        async with AsyncSessionLocal.begin() as database:
            database.add(AuditEvent(category="security", action=action))


async def prune() -> None:
    now = datetime.now(UTC)
    async with AsyncSessionLocal.begin() as database:
        await prune_push(database)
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
        evidence = (
            select(Report.id)
            .where(
                Report.evidence_expires_at <= now,
                or_(Report.evidence.is_not(None), Report.description.is_not(None)),
            )
            .order_by(Report.evidence_expires_at)
            .limit(500)
        )
        await database.execute(
            update(Report)
            .where(Report.id.in_(evidence))
            .values(evidence=None, description=None)
        )
        links = (
            select(PulseLink.id)
            .where(PulseLink.expires_at <= now - timedelta(days=7))
            .limit(500)
        )
        await database.execute(delete(PulseLink).where(PulseLink.id.in_(links)))
        offers = (
            select(RetentionOffer.conversation_id)
            .where(RetentionOffer.expires_at <= now)
            .limit(500)
        )
        await database.execute(
            delete(RetentionOffer).where(RetentionOffer.conversation_id.in_(offers))
        )
