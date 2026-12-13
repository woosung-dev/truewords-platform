"""add hoondok_personalization — 책갈피 개인화(관심 주제·요즘 마음)를 계정에 저장

Revision ID: zl2a3b4c5d6e
Revises: zk1f2a3b4c5d
"""

import sqlalchemy as sa
from alembic import op

revision = "zl2a3b4c5d6e"
down_revision = "zk1f2a3b4c5d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_personalization",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("interests", sa.JSON(), nullable=False),
        sa.Column("moods", sa.JSON(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_personalization")
