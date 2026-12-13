"""add hoondok_notice_categories · hoondok_notices — 공지 게시판과 관리자 분류

Revision ID: zh8c9d0e1f2a
Revises: zg7b8c9d0e1f
"""

import sqlalchemy as sa
from alembic import op

revision = "zh8c9d0e1f2a"
down_revision = "zg7b8c9d0e1f"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_notice_categories",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(length=20), nullable=False),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("name", name="uq_hoondok_notice_categories_name"),
    )
    op.create_table(
        "hoondok_notices",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "category_id",
            sa.Uuid(),
            sa.ForeignKey("hoondok_notice_categories.id", ondelete="SET NULL"),
            nullable=True,
        ),
        sa.Column("title", sa.String(length=120), nullable=False),
        sa.Column("body", sa.Text(), nullable=False),
        sa.Column("status", sa.String(length=16), nullable=False, server_default="draft"),
        sa.Column("pinned", sa.Boolean(), nullable=False, server_default=sa.false()),
        sa.Column("published_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_hoondok_notices_category_id", "hoondok_notices", ["category_id"])
    op.create_index("ix_hoondok_notices_status_published_at", "hoondok_notices", ["status", "published_at"])


def downgrade() -> None:
    op.drop_index("ix_hoondok_notices_status_published_at", table_name="hoondok_notices")
    op.drop_index("ix_hoondok_notices_category_id", table_name="hoondok_notices")
    op.drop_table("hoondok_notices")
    op.drop_table("hoondok_notice_categories")
