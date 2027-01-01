"""훈독 홈 배경 그림마다 넓은 화면에서 보일 위치"""

import sqlalchemy as sa
from alembic import op

revision = "c3a91e5d7f20"
down_revision = "f7b2d4e81a36"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_hero_focus",
        sa.Column("image", sa.String(36), primary_key=True),
        sa.Column("y", sa.Integer(), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_hero_focus")
