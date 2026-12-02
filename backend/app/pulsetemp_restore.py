"""Export current conversation policy or apply it to an isolated restored database."""

import argparse
import asyncio
from pathlib import Path
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, model_validator
from sqlalchemy import select, text

from app.db.session import AsyncSessionLocal, engine
from app.models import Conversation, Report
from app.schemas.lifecycle import Mode, State
from app.services.conversation_lifecycle import sweep_one


class Policy(BaseModel):
    id: UUID
    state: State
    retention_mode: Mode
    expires_at: AwareDatetime | None
    closed_at: AwareDatetime | None

    @model_validator(mode="after")
    def validate_deadline(self):
        if (self.expires_at is None) != (self.retention_mode == "permanent"):
            raise ValueError("Invalid policy deadline")
        return self


class Checkpoint(BaseModel):
    generated_at: AwareDatetime
    conversations: list[Policy]
    report_deadlines: dict[UUID, AwareDatetime]


async def export(path: Path) -> None:
    from app.repositories.conversation_repository import database_time

    async with AsyncSessionLocal() as db:
        await db.execute(text("SET TRANSACTION ISOLATION LEVEL REPEATABLE READ"))
        rows = await db.scalars(select(Conversation).order_by(Conversation.id))
        now = await database_time(db)
        deadlines = await db.execute(
            select(Report.id, Report.evidence_expires_at).where(
                Report.evidence_expires_at.is_not(None)
            )
        )
        checkpoint = Checkpoint(
            generated_at=now,
            report_deadlines=dict(deadlines.all()),
            conversations=[
                Policy(
                    id=row.id,
                    state=row.effective_state(now),
                    retention_mode=row.retention_mode,
                    expires_at=row.expires_at,
                    closed_at=row.closed_at,
                )
                for row in rows
            ],
        )
    with path.open("x", encoding="utf-8") as output:
        output.write(checkpoint.model_dump_json())
    print(f"Saved policy for {len(checkpoint.conversations)} conversations")


async def apply(path: Path) -> None:
    checkpoint = Checkpoint.model_validate_json(path.read_bytes())
    policies = {item.id: item for item in checkpoint.conversations}
    if len(policies) != len(checkpoint.conversations):
        raise ValueError("The checkpoint contains duplicate identities")
    async with AsyncSessionLocal.begin() as db:
        rows = list(await db.scalars(select(Conversation).with_for_update()))
        if any(row.id not in policies for row in rows):
            raise ValueError("The checkpoint does not cover all restored conversations")
        for row in rows:
            item = policies[row.id]
            # Keep closed states and the narrower purge deadline during a restore.
            if row.state == "expired":
                continue
            if item.retention_mode == "ephemeral":
                earlier = (
                    min(row.expires_at, item.expires_at)
                    if row.retention_mode == "ephemeral"
                    else item.expires_at
                )
                row.retention_mode = "ephemeral"
                row.expires_at = earlier
                if item.state == "expired":
                    row.expires_at = min(earlier, checkpoint.generated_at)
            elif row.retention_mode != "ephemeral":
                row.retention_mode = item.retention_mode
                row.expires_at = item.expires_at
            if item.state != "active" and row.state == "active":
                row.state = "closed"
                row.closed_at = (
                    item.closed_at or item.expires_at or checkpoint.generated_at
                )
        for report in await db.scalars(select(Report).with_for_update()):
            cutoff = checkpoint.report_deadlines.get(report.id)
            if cutoff is None:
                report.description = report.evidence = None
            else:
                report.evidence_expires_at = min(
                    cutoff, report.evidence_expires_at or cutoff
                )
    while True:
        async with AsyncSessionLocal() as db:
            if not await sweep_one(db):
                break
    print(
        f"Applied conservative retention policy to {len(rows)} restored conversations"
    )


async def run(action: str, path: Path) -> None:
    try:
        if action == "export":
            await export(path)
        else:
            await apply(path)
    finally:
        await engine.dispose()


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["export", "apply"])
    parser.add_argument("checkpoint", type=Path)
    parser.add_argument("--isolated-restore", action="store_true")
    arguments = parser.parse_args()
    if arguments.action == "apply" and not arguments.isolated_restore:
        parser.error("Apply only to an isolated restored database")
    asyncio.run(run(arguments.action, arguments.checkpoint))


if __name__ == "__main__":
    main()
