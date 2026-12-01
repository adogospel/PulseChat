"""Allow users with a guest session and no account credentials."""

import sqlalchemy as sa

from alembic import op

revision = "0003_guest_accounts"
down_revision = "0002_messaging"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.alter_column("users", "email", existing_type=sa.String(254), nullable=True)
    op.alter_column(
        "users", "password_hash", existing_type=sa.String(255), nullable=True
    )
    op.create_check_constraint(
        "ck_users_credentials_pair",
        "users",
        "(email IS NULL) = (password_hash IS NULL)",
    )


def downgrade() -> None:
    op.alter_column("users", "email", existing_type=sa.String(254), nullable=False)
    op.alter_column(
        "users", "password_hash", existing_type=sa.String(255), nullable=False
    )
    op.drop_constraint("ck_users_credentials_pair", "users", type_="check")
