"""Create direct conversations, members and messages."""

import sqlalchemy as sa

from alembic import op

revision = "0002_messaging"
down_revision = "0001_auth"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "conversations",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_low_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("user_high_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
        sa.CheckConstraint(
            "user_low_id < user_high_id", name="ck_conversations_ordered_pair"
        ),
        sa.UniqueConstraint(
            "user_low_id", "user_high_id", name="uq_conversations_pair"
        ),
    )
    op.create_table(
        "conversation_members",
        sa.Column(
            "conversation_id",
            sa.Uuid(),
            sa.ForeignKey("conversations.id", ondelete="CASCADE"),
            primary_key=True,
        ),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("last_read_message_id", sa.BigInteger()),
        sa.Column(
            "joined_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.now(),
            nullable=False,
        ),
    )
    op.create_index(
        "ix_conversation_members_user_conversation",
        "conversation_members",
        ["user_id", "conversation_id"],
    )
    op.create_table(
        "messages",
        sa.Column("id", sa.BigInteger(), sa.Identity(always=True), primary_key=True),
        sa.Column("conversation_id", sa.Uuid(), nullable=False),
        sa.Column("sender_id", sa.Uuid(), nullable=False),
        sa.Column("client_message_id", sa.Uuid(), nullable=False),
        sa.Column("content", sa.String(4000), nullable=False),
        sa.Column(
            "created_at",
            sa.DateTime(timezone=True),
            server_default=sa.func.clock_timestamp(),
            nullable=False,
        ),
        sa.ForeignKeyConstraint(
            ["conversation_id", "sender_id"],
            ["conversation_members.conversation_id", "conversation_members.user_id"],
            name="fk_messages_sender_membership",
            ondelete="CASCADE",
        ),
        sa.UniqueConstraint(
            "sender_id", "client_message_id", name="uq_messages_sender_client"
        ),
        sa.UniqueConstraint(
            "conversation_id", "id", name="uq_messages_conversation_id"
        ),
        sa.CheckConstraint(
            "char_length(content) BETWEEN 1 AND 4000", name="ck_messages_content"
        ),
    )
    op.create_foreign_key(
        "fk_conversation_members_read_message",
        "conversation_members",
        "messages",
        ["conversation_id", "last_read_message_id"],
        ["conversation_id", "id"],
    )


def downgrade() -> None:
    op.drop_constraint(
        "fk_conversation_members_read_message",
        "conversation_members",
        type_="foreignkey",
    )
    op.drop_table("messages")
    op.drop_index(
        "ix_conversation_members_user_conversation", table_name="conversation_members"
    )
    op.drop_table("conversation_members")
    op.drop_table("conversations")
