"""훈독 도우미 문의와 사용자가 직접 첨부한 화면."""

import sqlalchemy as sa
from alembic import op

revision = "4dca7ad93ac1"
down_revision = "24bbf2a954e9"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_inquiries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("kind", sa.String(16), nullable=False),
        sa.Column("message", sa.Text(), nullable=False),
        sa.Column("image", sa.LargeBinary(), nullable=True),
        sa.Column("resolved", sa.Boolean(), nullable=False),
    )
    op.create_index(
        "ix_hoondok_inquiries_created_at", "hoondok_inquiries", ["created_at"]
    )


def downgrade() -> None:
    op.drop_table("hoondok_inquiries")
