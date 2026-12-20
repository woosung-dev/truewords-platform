"""훈독 배경 제작 프롬프트와 재사용할 이미지 세트"""

import sqlalchemy as sa
from alembic import op

revision = "81fa9627abe3"
down_revision = "432cb7427abe"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_hero_prompts",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("title", sa.String(80), nullable=False),
        *(
            sa.Column(field, sa.Text(), nullable=False)
            for field in (
                "style",
                "scene",
                "composition",
                "dawn",
                "day",
                "dusk",
                "night",
            )
        ),
    )
    op.create_table(
        "hoondok_hero_sets",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("title", sa.String(80), nullable=False),
        sa.Column("category", sa.String(32), nullable=False),
        sa.Column(
            "prompt_id",
            sa.Uuid(),
            sa.ForeignKey("hoondok_hero_prompts.id", ondelete="SET NULL"),
        ),
        *(
            sa.Column(slot, sa.String(36), nullable=False)
            for slot in ("dawn", "day", "dusk", "night")
        ),
    )


def downgrade() -> None:
    op.drop_table("hoondok_hero_sets")
    op.drop_table("hoondok_hero_prompts")
