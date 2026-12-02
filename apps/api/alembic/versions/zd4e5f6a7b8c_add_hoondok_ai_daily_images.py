"""add hoondok_ai_daily_images — AI 훈독 콘텐츠에 매단 그림

Revision ID: zd4e5f6a7b8c
Revises: zc3d4e5f6a7b
"""

import sqlalchemy as sa
from alembic import op

revision = "zd4e5f6a7b8c"
down_revision = "zc3d4e5f6a7b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_ai_daily_images",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "content_id",
            sa.Uuid(),
            sa.ForeignKey("hoondok_ai_daily_contents.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("filename", sa.String(100), nullable=False),
        sa.Column("mime_type", sa.String(40), nullable=False),
        sa.Column("width", sa.Integer(), nullable=False),
        sa.Column("height", sa.Integer(), nullable=False),
        sa.Column("placement", sa.String(8), nullable=False),
        sa.Column("position", sa.String(8), nullable=False, server_default="above"),
        sa.Column("sort_order", sa.Integer(), nullable=False, server_default=sa.text("0")),
        sa.Column("caption", sa.String(120), nullable=True),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_hoondok_ai_daily_images_content_id", "hoondok_ai_daily_images", ["content_id"])


def downgrade() -> None:
    op.drop_index("ix_hoondok_ai_daily_images_content_id", table_name="hoondok_ai_daily_images")
    op.drop_table("hoondok_ai_daily_images")
