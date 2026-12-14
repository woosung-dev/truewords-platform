"""add jeongseong_closings — 정성 맺기(기간마다 1건)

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
    op.create_table(
        "jeongseong_closings",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("period_id", sa.Uuid(), sa.ForeignKey("jeongseong_periods.id"), nullable=False),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("note", sa.String(length=40), nullable=False),
        sa.Column("card_id", sa.Uuid(), sa.ForeignKey("word_cards.id"), nullable=True),
        sa.Column("way", sa.String(length=8), nullable=False),
        sa.Column("closed_on", sa.Date(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("period_id", name="uq_jeongseong_closings_period"),
    )
    op.create_index("ix_jeongseong_closings_user_id", "jeongseong_closings", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_jeongseong_closings_user_id", table_name="jeongseong_closings")
    op.drop_table("jeongseong_closings")
