"""add 남긴 훈독 카드 — hoondok_meditation_records card_* 칼럼(ENT-HD-029)·card_collection_items.meditation_record_id(ENT-HD-032)

Revision ID: zp6e7f8a9b0c
Revises: zo5d6e7f8a9b
"""

import sqlalchemy as sa
from alembic import op

revision = "zp6e7f8a9b0c"
down_revision = "zo5d6e7f8a9b"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("hoondok_meditation_records", sa.Column("card_sentence", sa.Text(), nullable=True))
    op.add_column(
        "hoondok_meditation_records",
        sa.Column("card_include_vow", sa.Boolean(), nullable=False, server_default=sa.text("false")),
    )
    op.add_column("hoondok_meditation_records", sa.Column("card_kept_at", sa.DateTime(timezone=True), nullable=True))
    op.add_column("hoondok_meditation_records", sa.Column("card_shared_at", sa.DateTime(timezone=True), nullable=True))

    op.add_column(
        "card_collection_items",
        sa.Column(
            "meditation_record_id", sa.Uuid(), sa.ForeignKey("hoondok_meditation_records.id"), nullable=True
        ),
    )
    op.create_index(
        "ix_card_collection_items_meditation_record_id", "card_collection_items", ["meditation_record_id"]
    )
    op.create_unique_constraint(
        "uq_card_collection_items_collection_meditation",
        "card_collection_items",
        ["collection_id", "meditation_record_id"],
    )
    op.create_check_constraint(
        "ck_card_collection_items_one_kind",
        "card_collection_items",
        "(card_id IS NULL) <> (meditation_record_id IS NULL)",
    )


def downgrade() -> None:
    op.execute("DELETE FROM card_collection_items WHERE meditation_record_id IS NOT NULL")
    op.drop_constraint("ck_card_collection_items_one_kind", "card_collection_items", type_="check")
    op.drop_constraint("uq_card_collection_items_collection_meditation", "card_collection_items", type_="unique")
    op.drop_index("ix_card_collection_items_meditation_record_id", table_name="card_collection_items")
    op.drop_column("card_collection_items", "meditation_record_id")
    op.drop_column("hoondok_meditation_records", "card_shared_at")
    op.drop_column("hoondok_meditation_records", "card_kept_at")
    op.drop_column("hoondok_meditation_records", "card_include_vow")
    op.drop_column("hoondok_meditation_records", "card_sentence")
