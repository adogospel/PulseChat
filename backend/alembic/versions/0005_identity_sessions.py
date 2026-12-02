"""Add contact IDs, recovery digests and device labels."""

import sqlalchemy as sa

from alembic import op

revision = "0005_identity_sessions"
down_revision = "0004_replies_guest_sessions"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "users",
        sa.Column(
            "pulse_id",
            sa.String(27),
            nullable=False,
            server_default=sa.text(
                "concat('pc_', substr(replace("
                "CAST(gen_random_uuid() AS VARCHAR), '-', ''), 1, 24))"
            ),
        ),
    )
    op.create_index("ix_users_pulse_id", "users", ["pulse_id"], unique=True)
    op.add_column("users", sa.Column("recovery_hash", sa.String(64), nullable=True))
    op.create_index("ix_users_recovery_hash", "users", ["recovery_hash"], unique=True)
    op.add_column(
        "refresh_tokens", sa.Column("device_name", sa.String(50), nullable=True)
    )


def downgrade() -> None:
    raise RuntimeError("Downgrade would discard existing contact IDs and recovery keys")
