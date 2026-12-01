"""Add optional reply links while preserving existing rows."""

import sqlalchemy as sa

from alembic import op

revision = "0004_replies_guest_sessions"
down_revision = "0003_guest_accounts"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute("SET LOCAL lock_timeout = '5s'")
    op.add_column("messages", sa.Column("reply_to_id", sa.BigInteger(), nullable=True))
    op.create_foreign_key(
        "fk_messages_reply_within_conversation",
        "messages",
        "messages",
        ["conversation_id", "reply_to_id"],
        ["conversation_id", "id"],
    )


def downgrade() -> None:
    if op.get_bind().scalar(
        sa.text("SELECT 1 FROM messages WHERE reply_to_id IS NOT NULL LIMIT 1")
    ):
        raise RuntimeError("Downgrade would discard existing reply links")
    op.drop_constraint(
        "fk_messages_reply_within_conversation", "messages", type_="foreignkey"
    )
    op.drop_column("messages", "reply_to_id")
