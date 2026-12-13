"""add hoondok_series_covers — 말씀 서고 저작물(시리즈) 표지 그림

Revision ID: zk1f2a3b4c5d
Revises: zj0e1f2a3b4c
"""

import sqlalchemy as sa
from alembic import op

revision = "zk1f2a3b4c5d"
down_revision = "zj0e1f2a3b4c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_series_covers",
        sa.Column("book_series", sa.String(length=200), primary_key=True),
        sa.Column("image_filename", sa.String(length=100), nullable=False),
        sa.Column("image_mime", sa.String(length=40), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_series_covers")
