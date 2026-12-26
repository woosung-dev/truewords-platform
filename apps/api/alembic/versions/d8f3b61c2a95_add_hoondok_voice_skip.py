"""낭독 제외 항목과 책별 설정 (ENT-HD-043·044).

Revision ID: d8f3b61c2a95
Revises: c5e8a1d37f42

처음 항목 8개를 넣는다. 책별 설정은 비어 있어 모든 책이 지금처럼 전부 읽는다.
정규식은 관리자가 화면에서 고치므로 이 목록은 처음 값일 뿐이다.
"""

import uuid

import sqlalchemy as sa
from alembic import op

revision = "d8f3b61c2a95"
down_revision = "c5e8a1d37f42"
branch_labels = None
depends_on = None

# (이름, 정규식). 2026-12 에 원문을 공개한 11권에서 세어 확인한 식이다.
ITEMS: list[tuple[str, list[str]]] = [
    (
        "출처",
        [
            r"\([^()]*(?:\d-\s*\d|\bpp?\.\s*\d|\d{4}\.\d\d\.\s?\d\d,)[^()]*\)",
            r"\((?:평화경|《|〈)[^()]*\d[^()]*\)",
            r"""(?:^|[.?!…"\'”’」』])\s*(\([^()]*\d{4}\.\s?\d[^()]*\))""",
            r"\)\s*(p\.\s*\d+)",
            r"\[(?:참|천|평)[^\]]*\d\](?![은는])",
            r"(?<![‘(\d])\d{2,3}-\d{1,3}, \d{4}\.\d\d\.\d\d\.?",
            r"^TM \d{4}\.\d\d\.\d\d,$",
            r"^천\d+\.\d+\.\d+:\d+$|^평-\d+$",
        ],
    ),
    (
        "쪽마다 찍힌 제목",
        [
            r"^\d{1,3} (천일국 뜻길|미래의 희망 퓨어워터|신종족메시아와 천보원 비전|참부모님 기도|참부모님 건강생활|참부모님 100선 휘호)$",
            r"^((?:제\d[부장]|\d편) .{1,40}) \d{1,3}$",
            r"^(?:창조이상세계와 지구의 미래|제1장 하나님과 창조본연의 세계|제2장 인간의 타락과 복귀, 지구환경 변화|제3장 지구환경 회복을 위한 노력)$",
        ],
    ),
    (
        "쪽 번호",
        [
            r"^(\d{1,3}) (?:천일국 뜻길|미래의 희망 퓨어워터|신종족메시아와 천보원 비전|참부모님 기도|참부모님 건강생활|참부모님 100선 휘호)$",
            r"^(?:제\d[부장]|\d편) .{1,40} (\d{1,3})$",
        ],
    ),
    (
        "숫자만 있는 줄",
        [
            r"^\d{2,3}$",
        ],
    ),
    (
        "괄호 속 한자",
        [
            r"\([一-龥][一-龥\s·,;]*\)",
        ],
    ),
    (
        "문단 번호",
        [
            r"""^(\d{1,4}[.)]?)\s+(?!(?:천일국 뜻길|미래의 희망 퓨어워터|신종족메시아와 천보원 비전|참부모님 기도|참부모님 건강생활|참부모님 100선 휘호)$)(?=[가-힣“"‘'(《])""",
        ],
    ),
    (
        "성경 구절",
        [
            r"\([^()]*\d+장\s*\d+[^()]*\)",
        ],
    ),
    (
        "제목 옆 날짜",
        [
            r"[가-힣)](?<!일)\s?(\(\d{4}\.\d{1,2}\.\d{1,2}(?:, [^()p]*)?\))$",
        ],
    ),
]


def upgrade() -> None:
    items = op.create_table(
        "hoondok_voice_skip_items",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("name", sa.String(length=20), nullable=False),
        sa.Column("patterns", sa.JSON(), nullable=False),
        sa.Column("is_builtin", sa.Boolean(), nullable=False),
        sa.Column("sort_order", sa.Integer(), nullable=False),
        sa.UniqueConstraint("name", name="uq_hoondok_voice_skip_items_name"),
    )
    op.create_table(
        "hoondok_voice_skip_volumes",
        sa.Column("volume", sa.String(length=512), primary_key=True),
        sa.Column(
            "item_id",
            sa.Uuid(),
            sa.ForeignKey("hoondok_voice_skip_items.id", ondelete="CASCADE"),
            primary_key=True,
        ),
    )
    op.bulk_insert(
        items,
        [
            {"id": uuid.uuid4(), "name": name, "patterns": patterns, "is_builtin": True, "sort_order": order}
            for order, (name, patterns) in enumerate(ITEMS)
        ],
    )


def downgrade() -> None:
    op.drop_table("hoondok_voice_skip_volumes")
    op.drop_table("hoondok_voice_skip_items")
