"""add hoondok_ai_daily_contents — 관리자 AI 훈독 콘텐츠 생성·편집·오픈일 공개

Revision ID: zc3d4e5f6a7b
Revises: a2f3b4c5d6e7
"""

import sqlalchemy as sa
from alembic import op

revision = "zc3d4e5f6a7b"
down_revision = "a2f3b4c5d6e7"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_ai_daily_contents",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("volume", sa.String(512), nullable=False),
        sa.Column("toc_slug", sa.String(100), nullable=False),
        sa.Column("location_label", sa.String(300), nullable=False),
        sa.Column("paragraph_from", sa.Integer(), nullable=False),
        sa.Column("paragraph_to", sa.Integer(), nullable=False),
        sa.Column("source_paragraphs", sa.JSON(), nullable=False),
        sa.Column("status", sa.String(16), nullable=False),
        sa.Column("error_message", sa.String(1000), nullable=True),
        sa.Column("model", sa.String(100), nullable=False),
        sa.Column("generation_started_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("generated_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("generation_seconds", sa.Float(), nullable=True),
        sa.Column("draft", sa.JSON(), nullable=True),
        sa.Column("quote_ok", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("open_date", sa.Date(), nullable=True),
        sa.Column("published", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("version", sa.Integer(), nullable=False, server_default=sa.text("1")),
        sa.Column("created_by", sa.Uuid(), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_hoondok_ai_daily_contents_toc_slug", "hoondok_ai_daily_contents", ["toc_slug"])
    # 오픈일당 공개 1건 — 공개된 행끼리만 겹치지 않게 한다
    op.create_index(
        "uq_hoondok_ai_daily_open_date_published",
        "hoondok_ai_daily_contents",
        ["open_date"],
        unique=True,
        postgresql_where=sa.text("published"),
    )


def downgrade() -> None:
    op.drop_index("uq_hoondok_ai_daily_open_date_published", table_name="hoondok_ai_daily_contents")
    op.drop_index("ix_hoondok_ai_daily_contents_toc_slug", table_name="hoondok_ai_daily_contents")
    op.drop_table("hoondok_ai_daily_contents")
