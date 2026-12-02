"""Add reusable contact links and preserve existing single-use invitations."""

import sqlalchemy as sa

from alembic import op

revision = "0009_contact_sharing"
down_revision = "0008_pulsetemp"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column(
        "pulse_links",
        sa.Column("kind", sa.String(7), nullable=False, server_default="invite"),
    )
    op.add_column("pulse_links", sa.Column("public_code", sa.String(43)))
    op.add_column("pulse_links", sa.Column("created_at", sa.DateTime(timezone=True)))
    op.alter_column("pulse_links", "expires_at", nullable=True)
    op.create_check_constraint(
        "ck_pulse_links_kind",
        "pulse_links",
        "(kind = 'invite' AND expires_at IS NOT NULL AND public_code IS NULL) "
        "OR (kind = 'contact' AND expires_at IS NULL AND public_code IS NOT NULL "
        "AND used_at IS NULL)",
    )
    op.create_index(
        "uq_pulse_links_active_contact",
        "pulse_links",
        ["owner_id"],
        unique=True,
        postgresql_where=sa.text("kind = 'contact' AND revoked_at IS NULL"),
    )


def downgrade() -> None:
    raise RuntimeError("Downgrading would discard contact links and creation dates")
