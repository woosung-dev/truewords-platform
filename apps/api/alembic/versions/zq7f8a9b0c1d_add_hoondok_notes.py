"""add 한 줄 기록 — hoondok_notes (ENT-HD-033)

Revision ID: zq7f8a9b0c1d
Revises: zp6e7f8a9b0c
"""

import sqlalchemy as sa
from alembic import op

revision = "zq7f8a9b0c1d"
down_revision = "zp6e7f8a9b0c"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "hoondok_notes",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("kind", sa.String(length=16), nullable=False),
        sa.Column("note_date", sa.Date(), nullable=False),
        sa.Column("card_id", sa.Uuid(), nullable=True),
        sa.Column("text", sa.Text(), nullable=False),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
        sa.CheckConstraint("kind IN ('daily', 'pray')", name="ck_hoondok_notes_kind"),
    )
    op.create_index("ix_hoondok_notes_user_id", "hoondok_notes", ["user_id"])
    op.create_index(
        "uq_hoondok_notes_daily_user_date",
        "hoondok_notes",
        ["user_id", "note_date"],
        unique=True,
        postgresql_where=sa.text("kind = 'daily'"),
    )


def downgrade() -> None:
    op.drop_index("uq_hoondok_notes_daily_user_date", table_name="hoondok_notes")
    op.drop_index("ix_hoondok_notes_user_id", table_name="hoondok_notes")
    op.drop_table("hoondok_notes")
