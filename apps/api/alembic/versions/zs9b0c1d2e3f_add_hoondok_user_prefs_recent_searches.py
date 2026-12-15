"""add 화면 설정·최근 검색 — hoondok_user_prefs (ENT-HD-035), hoondok_recent_searches (ENT-HD-036)

Revision ID: zs9b0c1d2e3f
Revises: zr8a9b0c1d2e
"""

import sqlalchemy as sa
from alembic import op

revision = "zs9b0c1d2e3f"
down_revision = "zr8a9b0c1d2e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_user_prefs",
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), primary_key=True),
        sa.Column("prefs", sa.JSON(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_table(
        "hoondok_recent_searches",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("query", sa.String(length=200), nullable=False),
        sa.Column("searched_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "query", name="uq_hoondok_recent_searches_user_query"),
    )
    op.create_index("ix_hoondok_recent_searches_user_id", "hoondok_recent_searches", ["user_id"])


def downgrade() -> None:
    op.drop_index("ix_hoondok_recent_searches_user_id", table_name="hoondok_recent_searches")
    op.drop_table("hoondok_recent_searches")
    op.drop_table("hoondok_user_prefs")
