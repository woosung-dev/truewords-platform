"""add hoondok device-to-account — 정성 맺기 칸·읽음 표시·화면 설정을 계정에 둔다

- jeongseong_periods: closed_on · closing_card_id · closing_note · closing_way (API-HD-095, nullable 추가만)
- hoondok_read_ranges (ENT-HD-030, API-HD-096)
- hoondok_user_prefs (ENT-HD-031, API-HD-097)

Revision ID: zn4c5d6e7f8a
Revises: zm3b4c5d6e7f
"""

import sqlalchemy as sa
from alembic import op

revision = "zn4c5d6e7f8a"
down_revision = "zm3b4c5d6e7f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("jeongseong_periods", sa.Column("closed_on", sa.Date(), nullable=True))
    op.add_column("jeongseong_periods", sa.Column("closing_card_id", sa.Uuid(), nullable=True))
    op.add_column("jeongseong_periods", sa.Column("closing_note", sa.String(length=40), nullable=True))
    op.add_column("jeongseong_periods", sa.Column("closing_way", sa.String(length=8), nullable=True))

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

    op.create_table(
        "hoondok_user_prefs",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("prefs", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_user_prefs")
    op.drop_index("ix_hoondok_read_ranges_user_id", table_name="hoondok_read_ranges")
    op.drop_table("hoondok_read_ranges")
    op.drop_column("jeongseong_periods", "closing_way")
    op.drop_column("jeongseong_periods", "closing_note")
    op.drop_column("jeongseong_periods", "closing_card_id")
    op.drop_column("jeongseong_periods", "closed_on")
