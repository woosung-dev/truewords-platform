"""북마크(ENT-HD-012) 목록에 보일 본문 앞부분. 예전 행은 비워 둔다."""

import sqlalchemy as sa
from alembic import op

revision = "b7d2e4f61a90"
down_revision = "9c317a5bd276"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("passage_marks", sa.Column("excerpt", sa.Text(), nullable=True))


def downgrade() -> None:
    op.drop_column("passage_marks", "excerpt")
