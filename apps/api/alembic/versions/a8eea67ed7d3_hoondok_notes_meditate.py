"""hoondok_notes 에 묵상 답(meditate) 추가 — ENT-HD-033 (API-HD-146·147)

Revision ID: a8eea67ed7d3
Revises: 94e1c87d53b2
"""

import sqlalchemy as sa
from alembic import op

revision = "a8eea67ed7d3"
down_revision = "94e1c87d53b2"
branch_labels = None
depends_on = None

table = "hoondok_notes"
check = "ck_hoondok_notes_kind"
unique = "uq_hoondok_notes_meditate_user_summary_question"
columns = ("summary_id", "question_index", "question", "volume", "section_position")


def upgrade() -> None:
    # SQLite 는 CHECK 를 바꾸려면 표를 다시 만든다 — batch 로 PG·SQLite 를 같이 다룬다
    with op.batch_alter_table(table) as batch:
        batch.add_column(sa.Column("summary_id", sa.Uuid(), nullable=True))
        batch.add_column(sa.Column("question_index", sa.Integer(), nullable=True))
        batch.add_column(sa.Column("question", sa.Text(), nullable=True))
        batch.add_column(sa.Column("volume", sa.String(length=512), nullable=True))
        batch.add_column(sa.Column("section_position", sa.Integer(), nullable=True))
        batch.drop_constraint(check, type_="check")
        batch.create_check_constraint(check, "kind IN ('daily', 'pray', 'meditate')")
    op.create_index(
        unique,
        table,
        ["user_id", "summary_id", "question_index"],
        unique=True,
        postgresql_where=sa.text("kind = 'meditate'"),
        sqlite_where=sa.text("kind = 'meditate'"),
    )


def downgrade() -> None:
    # 되돌리면 묵상 답은 사라진다 — 이전 CHECK 가 meditate 행을 받지 않는다
    op.execute(sa.text(f"DELETE FROM {table} WHERE kind = 'meditate'"))
    op.drop_index(unique, table_name=table)
    with op.batch_alter_table(table) as batch:
        batch.drop_constraint(check, type_="check")
        batch.create_check_constraint(check, "kind IN ('daily', 'pray')")
        for name in reversed(columns):
            batch.drop_column(name)
