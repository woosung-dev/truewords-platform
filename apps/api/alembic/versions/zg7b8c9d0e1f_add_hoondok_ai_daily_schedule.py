"""add hoondok_ai_daily_schedule — AI 훈독 편성표(날짜→콘텐츠)

옛 공개 행(published·open_date)을 편성표로 옮긴다. 옛 열·인덱스는 다음 배포에서 지운다.

Revision ID: zg7b8c9d0e1f
Revises: zf6a7b8c9d0e
"""

import sqlalchemy as sa
from alembic import op

revision = "zg7b8c9d0e1f"
down_revision = "zf6a7b8c9d0e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_ai_daily_schedule",
        sa.Column("day", sa.Date(), primary_key=True),
        sa.Column("content_id", sa.Uuid(), sa.ForeignKey("hoondok_ai_daily_contents.id"), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_hoondok_ai_daily_schedule_content_id", "hoondok_ai_daily_schedule", ["content_id"])
    # 옛 부분 유일 인덱스가 공개 오픈일당 1건을 보장했으므로 day 가 겹치지 않는다
    op.execute(
        """
        INSERT INTO hoondok_ai_daily_schedule (day, content_id, created_at, updated_at)
        SELECT open_date, id, updated_at, updated_at
        FROM hoondok_ai_daily_contents
        WHERE published = true AND open_date IS NOT NULL
        """
    )


def downgrade() -> None:
    op.drop_index("ix_hoondok_ai_daily_schedule_content_id", table_name="hoondok_ai_daily_schedule")
    op.drop_table("hoondok_ai_daily_schedule")
