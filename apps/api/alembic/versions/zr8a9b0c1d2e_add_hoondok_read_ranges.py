"""add 읽음 표시 — hoondok_read_ranges (ENT-HD-034)

Revision ID: zr8a9b0c1d2e
Revises: zq7f8a9b0c1d
"""

import sqlalchemy as sa
from alembic import op

revision = "zr8a9b0c1d2e"
down_revision = "zq7f8a9b0c1d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_read_ranges",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("volume", sa.String(length=512), nullable=False),
        sa.Column("ranges", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "volume", name="uq_hoondok_read_ranges_user_volume"),
    )
    op.create_index("ix_hoondok_read_ranges_user_id", "hoondok_read_ranges", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_hoondok_read_ranges_user_id", table_name="hoondok_read_ranges")
    op.drop_table("hoondok_read_ranges")
