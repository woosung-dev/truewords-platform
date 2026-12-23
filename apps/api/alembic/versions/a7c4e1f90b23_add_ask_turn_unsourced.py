"""AI 질문 답 기록에 출처 0건 답의 종류 칸."""

import sqlalchemy as sa
from alembic import op

revision = "a7c4e1f90b23"
down_revision = "b7d2e4f61a90"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hoondok_ask_turns", sa.Column("unsourced", sa.String(16), nullable=True))


def downgrade() -> None:
    op.drop_column("hoondok_ask_turns", "unsourced")
