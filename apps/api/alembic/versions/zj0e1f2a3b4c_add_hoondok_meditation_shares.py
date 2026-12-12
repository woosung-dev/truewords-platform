"""add hoondok_meditation_shares — 훈독 나눔(본인이 고른 것만)

Revision ID: zj0e1f2a3b4c
Revises: zi9d0e1f2a3b
"""

import sqlalchemy as sa
from alembic import op

revision = "zj0e1f2a3b4c"
down_revision = "zi9d0e1f2a3b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_meditation_shares",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("content_id", sa.Uuid(), nullable=False),
        sa.Column("open_date", sa.Date(), nullable=False),
        sa.Column("marked", sa.JSON(), nullable=False),
        sa.Column("find_text", sa.String(length=500), nullable=False),
        sa.Column("act_text", sa.String(length=500), nullable=False),
        sa.Column("show_name", sa.Boolean(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "open_date", "content_id", name="uq_hoondok_meditation_shares_user_day"),
    )
    op.create_index("ix_hoondok_meditation_shares_user_id", "hoondok_meditation_shares", ["user_id"])
    op.create_index(
        "ix_hoondok_meditation_shares_day", "hoondok_meditation_shares", ["open_date", "content_id", "created_at"]
    )


def downgrade() -> None:
    op.drop_index("ix_hoondok_meditation_shares_day", table_name="hoondok_meditation_shares")
    op.drop_index("ix_hoondok_meditation_shares_user_id", table_name="hoondok_meditation_shares")
    op.drop_table("hoondok_meditation_shares")
