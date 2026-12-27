"""이번 주 책갈피에 봉투를 연 시각 칸 (ENT-HD-039)."""

import sqlalchemy as sa
from alembic import op

revision = "c5e8a1d37f42"
down_revision = "a7c4e1f90b23"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hoondok_weekly_bookmarks", sa.Column("opened_at", sa.DateTime(timezone=True), nullable=True))


def downgrade() -> None:
    op.drop_column("hoondok_weekly_bookmarks", "opened_at")
