"""add public question interest columns + settings — 요즘 관심 점수·추천 표시 수

Revision ID: zf6a7b8c9d0e
Revises: ze5f6a7b8c9d
"""

import sqlalchemy as sa
from alembic import op

revision = "zf6a7b8c9d0e"
down_revision = "ze5f6a7b8c9d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hoondok_public_questions", sa.Column("embedding", sa.JSON(), nullable=True))
    op.add_column(
        "hoondok_public_questions",
        sa.Column("interest", sa.Integer(), nullable=False, server_default=sa.text("0")),
    )
    op.add_column("hoondok_public_questions", sa.Column("interest_on", sa.Date(), nullable=True))
    op.create_table(
        "hoondok_public_question_settings",
        sa.Column("id", sa.Integer(), primary_key=True),
        sa.Column("feed_size", sa.Integer(), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_public_question_settings")
    op.drop_column("hoondok_public_questions", "interest_on")
    op.drop_column("hoondok_public_questions", "interest")
    op.drop_column("hoondok_public_questions", "embedding")
