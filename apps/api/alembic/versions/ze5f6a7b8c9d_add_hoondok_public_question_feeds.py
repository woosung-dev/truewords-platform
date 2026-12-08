"""add hoondok_public_question_feeds — 날짜별 추천 질문 순서

Revision ID: ze5f6a7b8c9d
Revises: zd4e5f6a7b8c
"""

import sqlalchemy as sa
from alembic import op

revision = "ze5f6a7b8c9d"
down_revision = "zd4e5f6a7b8c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_public_question_feeds",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("items", sa.JSON(), nullable=False),
        sa.Column("built_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_public_question_feeds")
