"""답변 용어 치환 규칙 테이블 추가 (아멘→아주 등, 챗봇별 적용)

Revision ID: b3c4d5e6f7a8
Revises: a2f3b4c5d6e7
"""

import sqlalchemy as sa
from alembic import op

revision = "b3c4d5e6f7a8"
down_revision = "a2f3b4c5d6e7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # chatbot_ids 가 NULL 이면 모든 챗봇에 적용한다.
    op.create_table(
        "answer_term_rules",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("source_term", sa.String(100), nullable=False, unique=True),
        sa.Column("target_term", sa.String(100), nullable=False),
        sa.Column("enabled", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("chatbot_ids", sa.JSON(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("answer_term_rules")
