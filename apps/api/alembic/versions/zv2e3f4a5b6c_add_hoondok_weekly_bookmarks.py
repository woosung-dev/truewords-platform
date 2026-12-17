"""add 이번 주 책갈피 — hoondok_weekly_bookmarks (ENT-HD-039) + card_receipts 이관

Revision ID: zv2e3f4a5b6c
Revises: zu1d2e3f4a5b

받은 기록(card_receipts)은 그대로 두고, 사용자·주(일요일 시작, KST 서비스 하루)마다 그 주에 처음 받은 카드를
basis=legacy 로 옮긴다. 같은 날 여러 장이면 id 가 작은 쪽이다(card_receipts 에는 받은 시각이 없다).
이번 주보다 앞선 주는 꽂아 둔 것으로 보고 pinned_at 을 그 주 다음 월요일 05시(KST)로 둔다. 그 시각이 아직 오지 않았으면
(주일에 이관) 비워 두고 월요일부터 날짜로 꽂힌 것으로 본다.
"""

import uuid
from datetime import date, datetime, time, timedelta, timezone
from zoneinfo import ZoneInfo

import sqlalchemy as sa
from alembic import op

revision = "zv2e3f4a5b6c"
down_revision = "zu1d2e3f4a5b"
branch_labels = None
depends_on = None

KST = ZoneInfo("Asia/Seoul")
DAY_START_HOUR = 5  # app.core.common.clock 과 같은 값 — 마이그레이션은 앱 코드를 import 하지 않는다


def _week_start(day: date) -> date:
    return day - timedelta(days=(day.weekday() + 1) % 7)


def upgrade() -> None:
    weekly = op.create_table(
        "hoondok_weekly_bookmarks",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("user_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("week_start", sa.Date(), nullable=False),
        sa.Column("card_id", sa.Uuid(), sa.ForeignKey("word_cards.id"), nullable=False),
        sa.Column("basis", sa.String(length=16), nullable=False),
        sa.Column("pinned_at", sa.DateTime(timezone=True), nullable=True),
        sa.Column("created_at", sa.DateTime(timezone=True), nullable=False),
        sa.UniqueConstraint("user_id", "week_start", name="uq_hoondok_weekly_bookmarks_user_week"),
        sa.CheckConstraint(
            "basis IN ('jeongseong', 'woven', 'general', 'legacy')",
            name="ck_hoondok_weekly_bookmarks_basis",
        ),
    )

    receipts = sa.table(
        "card_receipts",
        sa.column("id", sa.Uuid()),
        sa.column("user_id", sa.Uuid()),
        sa.column("card_id", sa.Uuid()),
        sa.column("received_on", sa.Date()),
    )
    rows = op.get_bind().execute(
        sa.select(receipts.c.user_id, receipts.c.card_id, receipts.c.received_on, receipts.c.id).order_by(
            receipts.c.received_on, receipts.c.id
        )
    ).all()

    now = datetime.now(timezone.utc)
    this_week = _week_start((now.astimezone(KST) - timedelta(hours=DAY_START_HOUR)).date())
    first: dict[tuple[uuid.UUID, date], uuid.UUID] = {}
    for user_id, card_id, received_on, _ in rows:
        first.setdefault((user_id, _week_start(received_on)), card_id)

    values = []
    for (user_id, start), card_id in first.items():
        pinned_at = None
        if start < this_week:
            monday = datetime.combine(start + timedelta(days=8), time(DAY_START_HOUR), tzinfo=KST)
            pinned_at = monday.astimezone(timezone.utc) if monday <= now else None
        values.append(
            {
                "id": uuid.uuid4(),
                "user_id": user_id,
                "week_start": start,
                "card_id": card_id,
                "basis": "legacy",
                "pinned_at": pinned_at,
                "created_at": now,
            }
        )
    if values:
        op.bulk_insert(weekly, values)


def downgrade() -> None:
    op.drop_table("hoondok_weekly_bookmarks")
