"""add hoondok_bgm_tracks — 네 단계 훈독 배경음

Revision ID: zi9d0e1f2a3b
Revises: zh8c9d0e1f2a
"""

import sqlalchemy as sa
from alembic import op

revision = "zi9d0e1f2a3b"
down_revision = "zh8c9d0e1f2a"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_bgm_tracks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("title", sa.String(length=40), nullable=False),
        sa.Column("description", sa.String(length=120), nullable=False, server_default=""),
        sa.Column("image_filename", sa.String(length=100), nullable=False),
        sa.Column("image_mime", sa.String(length=40), nullable=False),
        sa.Column("audio_filename", sa.String(length=100), nullable=False),
        sa.Column("audio_mime", sa.String(length=40), nullable=False),
        sa.Column("audio_bytes", sa.Integer(), nullable=False),
        sa.Column("is_active", sa.Boolean(), nullable=False, server_default=sa.true()),
        sa.Column("position", sa.Integer(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )


def downgrade() -> None:
    op.drop_table("hoondok_bgm_tracks")
