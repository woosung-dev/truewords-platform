"""add 맞춤 첫 말씀 답 — hoondok_user_personal (ENT-HD-037)

Revision ID: zt0c1d2e3f4a
Revises: zs9b0c1d2e3f
"""

import sqlalchemy as sa
from alembic import op

revision = "zt0c1d2e3f4a"
down_revision = "zs9b0c1d2e3f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_user_personal",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("interests", sa.JSON(), nullable=False),
        sa.Column("moods", sa.JSON(), nullable=False),
        sa.Column("reading_time", sa.String(length=16), nullable=True),
        sa.Column("reading_length", sa.String(length=16), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint(
            "reading_time IS NULL OR reading_time IN ('dawn', 'commute', 'noon', 'night')",
            name="ck_hoondok_user_personal_reading_time",
        ),
        sa.CheckConstraint(
            "reading_length IS NULL OR reading_length IN ('short', 'long')",
            name="ck_hoondok_user_personal_reading_length",
        ),
    )


def downgrade() -> None:
    op.drop_table("hoondok_user_personal")
