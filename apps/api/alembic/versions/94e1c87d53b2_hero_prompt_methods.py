"""훈독 그림 제작 방식별 프롬프트. 기존 프롬프트는 시간대별 입력 방식으로 유지한다."""

import json
from pathlib import Path
from uuid import NAMESPACE_URL, uuid5

import sqlalchemy as sa
from alembic import op

revision = "94e1c87d53b2"
down_revision = "81fa9627abe3"
branch_labels = None
depends_on = None

table = "hoondok_hero_prompts"
prompts = sa.table(
    table,
    sa.column("id", sa.Uuid()),
    *(
        sa.column(name, sa.Text())
        for name in (
            "title",
            "method",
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


def _records():
    source = (
        Path(__file__).resolve().parents[1] / "seed" / "hero_prompts_94e1c87d53b2.json"
    )
    data = json.loads(source.read_text(encoding="utf-8"))
    return [
        dict(
            id=uuid5(NAMESPACE_URL, f"hoondok/hero/prompt/{revision}/{index}"),
            style=data["style"],
            composition="",
            dawn="",
            day="",
            dusk="",
            night="",
            **item,
        )
        for index, item in enumerate(data["prompts"])
    ]


def upgrade() -> None:
    op.add_column(
        table,
        sa.Column("method", sa.String(12), nullable=False, server_default="guided"),
    )
    op.bulk_insert(prompts, _records())


def downgrade() -> None:
    # 운영자가 수정한 요청문이나 새 형식의 자료를 이전 형식으로 잘못 해석하지 않는다.
    conn = op.get_bind()
    for row in _records():
        conn.execute(
            prompts.delete().where(*(prompts.c[k] == v for k, v in row.items()))
        )
    if conn.scalar(
        sa.select(sa.func.count())
        .select_from(prompts)
        .where(prompts.c.method != "guided")
    ):
        raise RuntimeError(
            "자유 작성·화풍 전용 프롬프트가 남아 있어 이전 형식으로 되돌릴 수 없습니다"
        )
    op.drop_column(table, "method")
