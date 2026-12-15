"""add card_collections·card_collection_items — 나만의 모음(ENT-HD-031·032)

Revision ID: zo5d6e7f8a9b
Revises: zn4c5d6e7f8a
"""

import sqlalchemy as sa
from alembic import op

revision = "zo5d6e7f8a9b"
down_revision = "zn4c5d6e7f8a"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "card_collections",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("name", sa.String(length=20), nullable=False),
        sa.Column("is_default", sa.Boolean(), nullable=False, server_default=sa.text("false")),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.Column("updated_at", sa.DateTime(timezone=True), nullable=False),
    )
    op.create_index("ix_card_collections_user_id", "card_collections", ["user_id"])
    # 사용자당 기본 모음 1개
    op.create_index(
        "uq_card_collections_user_default",
        "card_collections",
        ["user_id"],
        unique=True,
        postgresql_where=sa.text("is_default"),
    )
    op.create_table(
        "card_collection_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column(
            "collection_id", sa.Uuid(), sa.ForeignKey("card_collections.id", ondelete="CASCADE"), nullable=False
        ),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("card_id", sa.Uuid(), sa.ForeignKey("word_cards.id"), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("collection_id", "card_id", name="uq_card_collection_items_collection_card"),
    )
    op.create_index("ix_card_collection_items_collection_id", "card_collection_items", ["collection_id"])
    op.create_index("ix_card_collection_items_user_id", "card_collection_items", ["user_id"])
    op.create_index("ix_card_collection_items_card_id", "card_collection_items", ["card_id"])


def downgrade() -> None:
    op.drop_index("ix_card_collection_items_card_id", table_name="card_collection_items")
    op.drop_index("ix_card_collection_items_user_id", table_name="card_collection_items")
    op.drop_index("ix_card_collection_items_collection_id", table_name="card_collection_items")
    op.drop_table("card_collection_items")
    op.drop_index("uq_card_collections_user_default", table_name="card_collections")
    op.drop_index("ix_card_collections_user_id", table_name="card_collections")
    op.drop_table("card_collections")
