"""훈독 홈 배경과 편성"""

import sqlalchemy as sa
from alembic import op

revision = "432cb7427abe"
down_revision = "zx4a5b6c7d8e"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_hero_uploads",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("category", sa.String(32), nullable=False),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("content", sa.LargeBinary(), nullable=False),
    )
    op.create_table(
        "hoondok_hero_overrides",
        sa.Column("scope", sa.String(10), primary_key=True),
        sa.Column("slot", sa.String(5), primary_key=True),
        sa.Column("image", sa.String(36), nullable=False),
    )
    op.create_index("ix_hero_image", "hoondok_hero_overrides", ["image"])


def downgrade() -> None:
    op.drop_table("hoondok_hero_overrides")
    op.drop_table("hoondok_hero_uploads")
