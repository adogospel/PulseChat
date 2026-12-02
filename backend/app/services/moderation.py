from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

from fastapi import HTTPException
from sqlalchemy import delete, func, select, update
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.security import new_pulse_id
from app.models import (
    AuditEvent,
    Conversation,
    ConversationRequest,
    DataRequest,
    Message,
    ProductActivity,
    PushPreference,
    PushSubscription,
    RefreshToken,
    Report,
    Sanction,
    User,
)
from app.repositories.token_repository import revoke_user_sessions
from app.repositories.user_repository import find_user
from app.schemas.administration import DataInput, SanctionInput
from app.websockets.manager import manager

PAGE_SIZE = 30


def audit(
    db: AsyncSession, actor: User, action: str, target: UUID | None = None
) -> None:
    db.add(
        AuditEvent(category="audit", actor_id=actor.id, target_id=target, action=action)
    )


async def overview(db: AsyncSession) -> dict[str, int]:
    open_reports = select(func.count(Report.id)).where(
        Report.state.in_(("pending", "reviewing"))
    )
    subject_access = select(func.count(User.id)).where(User.can_access)
    restrictions = select(func.count(User.id)).where(
        User.moderation_banned
        | (User.access_suspended_until > func.now())
        | (User.contact_restricted_until > func.now())
        | (User.suspended_until > func.now())
    )
    result = await db.execute(
        select(
            subject_access.scalar_subquery().label("identities"),
            select(func.count(Conversation.id))
            .scalar_subquery()
            .label("conversations"),
            select(func.count(Message.id)).scalar_subquery().label("messages"),
            open_reports.scalar_subquery().label("open_reports"),
            restrictions.scalar_subquery().label("restricted"),
        )
    )
    return dict(result.mappings().one()) | {"websockets": manager.connection_count}


async def user_page(db, query: str, offset: int):
    statement = select(
        User.id,
        User.username,
        User.display_name,
        User.role,
        User.is_active,
        User.moderation_banned,
        User.access_suspended_until,
        User.contact_restricted_until,
        User.suspended_until,
    )
    if query:
        statement = statement.where(
            User.username.startswith(query.lower(), autoescape=True)
            | User.display_name.icontains(query, autoescape=True)
        )
    return await page(db, statement.order_by(User.username), offset)


async def page(db: AsyncSession, statement, offset: int):
    rows = (
        (await db.execute(statement.offset(offset).limit(PAGE_SIZE + 1)))
        .mappings()
        .all()
    )
    return {
        "items": [dict(row) for row in rows[:PAGE_SIZE]],
        "next_offset": offset + PAGE_SIZE
        if len(rows) > PAGE_SIZE and offset < 9960
        else None,
    }


async def user_activity(db, target: UUID, offset: int):
    if not await find_user(db, target):
        raise HTTPException(404, "Identity unavailable")
    sanctions = await page(
        db, sanction_query().where(Sanction.user_id == target), offset
    )
    sessions = await page(
        db,
        select(
            RefreshToken.session_id,
            RefreshToken.created_at,
            RefreshToken.expires_at,
        )
        .where(
            RefreshToken.user_id == target,
            RefreshToken.revoked_at.is_(None),
            RefreshToken.expires_at > func.now(),
        )
        .order_by(RefreshToken.created_at.desc(), RefreshToken.id),
        offset,
    )
    return {"sanctions": sanctions, "sessions": sessions}


def sanction_query():
    return select(
        Sanction.id,
        Sanction.user_id,
        Sanction.actor_id,
        Sanction.kind,
        Sanction.reason,
        Sanction.created_at,
        Sanction.expires_at,
        Sanction.revoked_at,
        Sanction.revoked_by,
    ).order_by(Sanction.created_at.desc(), Sanction.id)


async def mutable_subject(db: AsyncSession, id: UUID) -> User:
    user = await find_user(db, id, lock=True)
    if user is None or user.role != "user":
        raise HTTPException(404, "Moderatable identity unavailable")
    return user


async def project_sanctions(db: AsyncSession, user: User, now: datetime) -> None:
    rows = (
        await db.execute(
            select(Sanction.kind, func.max(Sanction.expires_at))
            .where(
                Sanction.user_id == user.id,
                Sanction.revoked_at.is_(None),
                (Sanction.expires_at.is_(None) | (Sanction.expires_at > now)),
            )
            .group_by(Sanction.kind)
        )
    ).all()
    active = dict(rows)
    user.moderation_banned = "ban" in active
    user.access_suspended_until = active.get("suspension")
    user.contact_restricted_until = active.get("restriction")


async def sanction(
    db: AsyncSession, actor: User, id: UUID, data: SanctionInput
) -> UUID:
    if data.kind == "ban" and actor.role != "admin":
        raise HTTPException(403, "Only an administrator may issue a ban")
    if (data.minutes is not None) != (data.kind in {"restriction", "suspension"}):
        raise HTTPException(422, "Only timed sanctions require a duration")
    target = await mutable_subject(db, id)
    now = datetime.now(UTC)
    entry = Sanction(
        user_id=id,
        actor_id=actor.id,
        kind=data.kind,
        reason=data.reason,
        expires_at=now + timedelta(minutes=data.minutes) if data.minutes else None,
    )
    db.add(entry)
    await db.flush()
    await project_sanctions(db, target, now)
    ended = set()
    if data.kind in {"suspension", "ban"}:
        ended = await revoke_user_sessions(db, id, now)
    audit(db, actor, f"sanction_{data.kind}", entry.id)
    await db.commit()
    manager.revoke(id, ended)
    return entry.id


async def revoke_sanction(db: AsyncSession, actor: User, id: UUID) -> None:
    subject = await db.scalar(select(Sanction.user_id).where(Sanction.id == id))
    if subject is None:
        raise HTTPException(404, "Sanction unavailable")
    user = await mutable_subject(db, subject)
    row = await db.get(Sanction, id, with_for_update=True)
    if row.kind == "ban" and actor.role != "admin":
        raise HTTPException(403, "Only an administrator may revoke a ban")
    if row.revoked_at is not None:
        return
    now = datetime.now(UTC)
    row.revoked_at = now
    row.revoked_by = actor.id
    await db.flush()
    await project_sanctions(db, user, now)
    audit(db, actor, "sanction_revoked", id)
    await db.commit()


def report_query():
    return select(
        Report.id,
        Report.subject_id,
        Report.target_type,
        Report.category,
        Report.state,
        Report.created_at,
    ).order_by(Report.created_at.desc(), Report.id)


async def review_evidence(db: AsyncSession, actor: User, id: UUID):
    report = await db.get(Report, id)
    if not report:
        raise HTTPException(404, "Report unavailable")
    audit(db, actor, "report_evidence_read", id)
    await db.commit()
    return {
        "id": id,
        "category": report.category,
        "state": report.state,
        "description": report.description
        if report.evidence_expires_at is None
        or report.evidence_expires_at > datetime.now(UTC)
        else None,
        "evidence": report.evidence
        if report.evidence_expires_at is None
        or report.evidence_expires_at > datetime.now(UTC)
        else None,
    }


async def decide_report(db: AsyncSession, actor: User, id: UUID, state: str) -> None:
    row = await db.get(Report, id, with_for_update=True)
    if not row:
        raise HTTPException(404, "Report unavailable")
    transitions = {"pending": {"reviewing"}, "reviewing": {"resolved", "dismissed"}}
    if state not in transitions.get(row.state, set()):
        raise HTTPException(409, "Report transition unavailable")
    row.state = state
    audit(db, actor, f"report_{state}", id)
    await db.commit()


async def request_data(db: AsyncSession, user: User, data: DataInput) -> None:
    created = await db.scalar(
        insert(DataRequest)
        .values(
            user_id=user.id,
            kind=data.kind,
            description=data.description,
        )
        .on_conflict_do_nothing()
        .returning(DataRequest.id)
    )
    if created is None:
        raise HTTPException(409, "A matching request is already pending")
    await db.commit()


def data_query():
    return select(
        DataRequest.id,
        DataRequest.user_id,
        DataRequest.kind,
        DataRequest.description,
        DataRequest.created_at,
        DataRequest.resolved_at,
        DataRequest.resolution,
    ).order_by(DataRequest.created_at.desc(), DataRequest.id)


async def decide_data(db: AsyncSession, actor: User, id: UUID, resolution: str) -> None:
    row = await db.get(DataRequest, id, with_for_update=True)
    if not row:
        raise HTTPException(404, "Data request unavailable")
    if (
        row.resolved_at is not None
        or (resolution == "erase" and row.kind != "erasure")
        or (row.kind == "erasure" and resolution == "completed")
    ):
        raise HTTPException(409, "Data request transition unavailable")
    now = datetime.now(UTC)
    ended = set()
    if resolution == "erase":
        user = await mutable_subject(db, row.user_id)
        ended = await revoke_user_sessions(db, user.id, now)
        user.username = "deleted_" + uuid4().hex[:22]
        user.display_name = "Deleted identity"
        user.pulse_id = new_pulse_id()
        user.email = user.password_hash = user.recovery_hash = user.bio = (
            user.avatar_url
        ) = None
        user.last_seen_at = None
        user.visibility = "invisible"
        user.is_active = False
        await db.execute(
            update(ConversationRequest)
            .where(
                (ConversationRequest.sender_id == user.id)
                | (ConversationRequest.recipient_id == user.id),
                ConversationRequest.state == "pending",
            )
            .values(state="cancelled")
        )
        await db.execute(delete(RefreshToken).where(RefreshToken.user_id == user.id))
        await db.execute(
            delete(ProductActivity).where(ProductActivity.user_id == user.id)
        )
        await db.execute(
            delete(PushPreference).where(PushPreference.user_id == user.id)
        )
        await db.execute(
            delete(PushSubscription).where(PushSubscription.user_id == user.id)
        )
    row.resolution = resolution
    row.resolved_at = now
    row.description = None
    audit(db, actor, f"data_{resolution}", id)
    await db.commit()
    manager.revoke(row.user_id, ended)
