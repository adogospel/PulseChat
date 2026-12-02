"""Add session-scoped Web Push and privacy-preserving adoption records."""

import sqlalchemy as sa

from alembic import op

revision = "0010_pulse_push"
down_revision = "0009_contact_sharing"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "push_preferences",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        *(
            sa.Column(name, sa.Boolean(), nullable=False, server_default=sa.true())
            for name in ("messages", "requests", "expiry", "security")
        ),
        sa.Column("analytics", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("analytics_since", sa.Date()),
        sa.Column("first_response_on", sa.Date()),
    )
    op.create_table(
        "push_subscriptions",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("session_id", sa.Uuid(), nullable=False, unique=True),
        sa.Column("endpoint", sa.Text(), nullable=False),
        sa.Column("endpoint_digest", sa.String(64), nullable=False, unique=True),
        sa.Column("p256dh", sa.String(87), nullable=False),
        sa.Column("auth", sa.String(22), nullable=False),
        sa.Column("expires_at", sa.DateTime(timezone=True)),
    )
    op.create_index("ix_push_subscriptions_user_id", "push_subscriptions", ["user_id"])
    op.create_table(
        "push_jobs",
        sa.Column("id", sa.BigInteger(), primary_key=True),
        sa.Column(
            "subscription_id",
            sa.Uuid(),
            sa.ForeignKey("push_subscriptions.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("kind", sa.String(12), nullable=False),
        sa.Column("event_key", sa.String(120), nullable=False),
        sa.Column("actor_id", sa.Uuid()),
        sa.Column("conversation_id", sa.Uuid()),
        sa.Column("message_id", sa.BigInteger()),
        sa.Column("request_id", sa.Uuid()),
        sa.Column("deadline", sa.DateTime(timezone=True)),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            nullable=False,
            server_default=sa.func.now(),
        ),
        sa.Column("available_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("attempts", sa.Integer(), nullable=False, server_default="0"),
        sa.Column("finished_at", sa.DateTime(timezone=True)),
        sa.UniqueConstraint("subscription_id", "event_key", name="uq_push_job_event"),
    )
    op.create_index(
        "ix_push_jobs_ready",
        "push_jobs",
        ["available_at"],
        postgresql_where=sa.text("finished_at IS NULL"),
    )
    op.create_index("ix_push_jobs_finished_at", "push_jobs", ["finished_at"])
    op.create_table(
        "product_activity",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("kind", sa.String(16), primary_key=True),
    )
    op.create_index("ix_product_activity_day", "product_activity", ["day"])
    op.create_table(
        "push_daily_counts",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("outcome", sa.String(16), primary_key=True),
        sa.Column("total", sa.BigInteger(), nullable=False),
    )


def downgrade() -> None:
    for table in (
        "push_daily_counts",
        "product_activity",
        "push_jobs",
        "push_subscriptions",
        "push_preferences",
    ):
        op.drop_table(table)
