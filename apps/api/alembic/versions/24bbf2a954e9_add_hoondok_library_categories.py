"""add hoondok_library_categories · hoondok_library_category_series — 서고 분류 (ENT-HD-041·042)

Revision ID: 24bbf2a954e9
Revises: a8eea67ed7d3
"""

import sqlalchemy as sa
from alembic import op

revision = "24bbf2a954e9"
down_revision = "a8eea67ed7d3"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # 시드 없음 — 분류는 비어서 시작하고 관리자가 만든다
    op.create_table(
        "hoondok_library_categories",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(length=20), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.Column("is_visible", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("name", name="uq_hoondok_library_categories_name"),
    )
    op.create_table(
        "hoondok_library_category_series",
        sa.Column("series_key", sa.String(length=200), primary_key=True),
        sa.Column(
            "category_id",
            sa.Uuid(),
            sa.ForeignKey("hoondok_library_categories.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("sort_order", sa.Integer(), nullable=False),
    )
    op.create_index(
        "ix_hoondok_library_category_series_category_id",
        "hoondok_library_category_series",
        ["category_id"],
    )


def downgrade() -> None:
    op.drop_index(
        "ix_hoondok_library_category_series_category_id",
        table_name="hoondok_library_category_series",
    )
    op.drop_table("hoondok_library_category_series")
    op.drop_table("hoondok_library_categories")
