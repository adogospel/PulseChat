"""Add PulseLink invitations and conversation lifecycle controls."""

import sqlalchemy as sa
from sqlalchemy.dialects.postgresql import JSONB

from alembic import op

revision = "0008_pulsetemp"
down_revision = "0007_staff_moderation"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "conversations",
        sa.Column("state", sa.String(8), nullable=False, server_default="active"),
    )
    op.add_column(
        "conversations",
        sa.Column(
            "retention_mode", sa.String(9), nullable=False, server_default="permanent"
        ),
    )
    for name in ("expires_at", "closed_at", "purged_at"):
        op.add_column("conversations", sa.Column(name, sa.DateTime(timezone=True)))
    op.create_check_constraint(
        "ck_conversations_state",
        "conversations",
        "state IN ('active','closed','expired')",
    )
    op.create_check_constraint(
        "ck_conversations_retention",
        "conversations",
        "(retention_mode = 'permanent' AND expires_at IS NULL) OR "
        "(retention_mode IN ('closing','ephemeral') AND expires_at IS NOT NULL)",
    )
    op.create_index(
        "uq_conversations_active_pair",
        "conversations",
        ["user_low_id", "user_high_id"],
        unique=True,
        postgresql_where=sa.text("state = 'active'"),
    )
    op.create_index(
        "ix_conversations_expiry",
        "conversations",
        ["expires_at"],
        postgresql_where=sa.text("expires_at IS NOT NULL AND purged_at IS NULL"),
    )
    op.drop_constraint("uq_conversations_pair", "conversations", type_="unique")
    op.add_column("conversation_members", sa.Column("hidden_through", sa.BigInteger()))
    op.add_column(
        "conversation_members", sa.Column("archived_at", sa.DateTime(timezone=True))
    )
    op.add_column("conversation_requests", sa.Column("retention_terms", JSONB()))
    op.add_column(
        "reports", sa.Column("evidence_expires_at", sa.DateTime(timezone=True))
    )
    op.create_index(
        "ix_reports_evidence_expires_at", "reports", ["evidence_expires_at"]
    )
    op.execute(
        "UPDATE reports SET evidence_expires_at = "
        "clock_timestamp() + INTERVAL '90 days' "
        "WHERE evidence IS NOT NULL OR description IS NOT NULL"
    )
    op.create_table(
        "retention_offers",
        sa.Column(
            "conversation_id",
            sa.Uuid(),
            sa.ForeignKey("conversations.id"),
            primary_key=True,
        ),
        sa.Column("id", sa.Uuid(), nullable=False),
        sa.Column("proposer_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("terms", JSONB(), nullable=False),
        sa.Column("reopen", sa.Boolean(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index(
        "ix_retention_offers_expires_at", "retention_offers", ["expires_at"]
    )
    op.create_table(
        "request_mutes",
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("peer_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
    )
    op.create_table(
        "pulse_links",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("digest", sa.String(64), unique=True, nullable=False),
        sa.Column("terms", JSONB(), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("used_at", sa.DateTime(timezone=True)),
        sa.Column("revoked_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_pulse_links_owner_id", "pulse_links", ["owner_id"])
    op.create_index("ix_pulse_links_expires_at", "pulse_links", ["expires_at"])


def downgrade() -> None:
    raise RuntimeError(
        "A downgrade would remove PulseTemp lifecycle and purge safeguards"
    )
