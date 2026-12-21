"""계정별 사진 카드 바탕 두 자리."""

import sqlalchemy as sa
from alembic import op

revision = "9c317a5bd276"
down_revision = "4dca7ad93ac1"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_card_photos",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "user_id",
            sa.Uuid(),
            sa.ForeignKey("users.id", ondelete="CASCADE"),
            nullable=False,
        ),
        sa.Column("slot", sa.Integer(), nullable=False),
        sa.Column("jpeg", sa.LargeBinary(), nullable=False),
        sa.UniqueConstraint("user_id", "slot"),
        sa.CheckConstraint("slot IN (1, 2)", name="card_photo_slot"),
    )


def downgrade() -> None:
    op.drop_table("hoondok_card_photos")
