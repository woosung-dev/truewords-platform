"""data_source_categories.key 고유성을 unique index 하나로 맞춘다

Revision ID: zu1d2e3f4a5b
Revises: zt0c1d2e3f4a

1ee1295dc7f4 는 테이블이 없을 때만 만들기 때문에 환경마다 모양이 다를 수 있다.
- 마이그레이션으로 만든 DB: UNIQUE 제약 data_source_categories_key_key + 일반 index
- create_all(비운영 init_db)로 먼저 만든 DB: unique index ix_data_source_categories_key
어느 쪽이든 모델(Field(unique=True, index=True))과 같은 unique index 하나로 수렴시킨다.
한 트랜잭션 안에서 바꾸므로 고유성이 비는 순간은 밖에서 보이지 않는다.
"""

from alembic import op

revision = "zu1d2e3f4a5b"
down_revision = "zt0c1d2e3f4a"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.execute(
        "ALTER TABLE data_source_categories "
        "DROP CONSTRAINT IF EXISTS data_source_categories_key_key"
    )
    op.execute("DROP INDEX IF EXISTS ix_data_source_categories_key")
    op.execute(
        "CREATE UNIQUE INDEX ix_data_source_categories_key "
        "ON data_source_categories (key)"
    )


def downgrade() -> None:
    # 1ee1295dc7f4 가 만든 모양(UNIQUE 제약 + 일반 index)으로 되돌린다.
    op.execute("DROP INDEX IF EXISTS ix_data_source_categories_key")
    op.execute(
        "ALTER TABLE data_source_categories "
        "ADD CONSTRAINT data_source_categories_key_key UNIQUE (key)"
    )
    op.execute(
        "CREATE INDEX ix_data_source_categories_key "
        "ON data_source_categories (key)"
    )
