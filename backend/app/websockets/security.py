import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from uuid import UUID

PROTOCOL = "pulsechat.v1"
TICKET_SECONDS = 30


@dataclass(frozen=True)
class Ticket:
    user_id: UUID
    session_id: UUID
    expires_at: datetime
    authenticated_until: datetime


class TicketStore:
    def __init__(self):
        self.tickets: dict[str, Ticket] = {}

    def issue(
        self, user_id: UUID, session_id: UUID, deadline: datetime
    ) -> tuple[str, datetime] | None:
        now = datetime.now(UTC)
        for key, ticket in tuple(self.tickets.items()):
            if ticket.expires_at <= now:
                del self.tickets[key]
        if deadline <= now or len(self.tickets) >= 2048:
            return None
        if sum(ticket.user_id == user_id for ticket in self.tickets.values()) >= 12:
            return None
        raw = secrets.token_urlsafe(32)
        expires = min(deadline, now + timedelta(seconds=TICKET_SECONDS))
        self.tickets[raw] = Ticket(user_id, session_id, expires, deadline)
        return raw, expires

    def consume(self, raw: str) -> Ticket | None:
        ticket = self.tickets.pop(raw, None)
        if ticket and ticket.expires_at > datetime.now(UTC):
            return ticket
        return None


tickets = TicketStore()
