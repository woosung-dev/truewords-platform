"""add hoondok_meditation_records — 로그인 사용자의 네 단계 훈독 진행 원본

Revision ID: zm3b4c5d6e7f
Revises: zk1f2a3b4c5d
"""

import sqlalchemy as sa
from alembic import op

revision = "zm3b4c5d6e7f"
down_revision = "zk1f2a3b4c5d"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_meditation_records",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("content_id", sa.Uuid(), nullable=False),
        sa.Column("open_date", sa.Date(), nullable=False),
        sa.Column("progress", sa.JSON(), nullable=False),
        sa.Column("finished_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "open_date", "content_id", name="uq_hoondok_meditation_records_user_day"),
    )
    op.create_index("ix_hoondok_meditation_records_user_id", "hoondok_meditation_records", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_hoondok_meditation_records_user_id", table_name="hoondok_meditation_records")
    op.drop_table("hoondok_meditation_records")
