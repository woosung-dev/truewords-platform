"""이번 주 책갈피 — ENT-HD-039 hoondok_weekly_bookmarks (API-HD-134~137·156, DEC-PWA-035).

사용자·주(일요일 시작)마다 책갈피 1장을 고정한다. 카드는 기기가 관심·정성 주제로 고르고 서버는 처음 넣은 값만 지킨다.
고른 이유는 종류(`basis`)만 두고 관심 주제·요즘 마음 값은 저장하지 않는다. 엮인 줄은 저장하지 않고 그 주 네 단계 훈독
기록에서 계산한다. 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Column, ForeignKey, String, UniqueConstraint, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

# jeongseong = 개인 정성 주제, woven = 지난주 엮은 날의 편성 주제, general = 관심·마음·일반, legacy = card_receipts 이관
WEEKLY_BASES = ("jeongseong", "woven", "general", "legacy")


class WeeklyBookmarkRow(SQLModel, table=True):
    """ENT-HD-039 사용자·주마다 1건. 넣은 뒤 카드는 바꾸지 않는다. pinned_at 은 "정원에 꽂아 두기"를 누른 시각이다."""

    __tablename__ = "hoondok_weekly_bookmarks"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        UniqueConstraint("user_id", "week_start", name="uq_hoondok_weekly_bookmarks_user_week"),
        CheckConstraint(
            "basis IN ('jeongseong', 'woven', 'general', 'legacy')",
            name="ck_hoondok_weekly_bookmarks_basis",
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False))
    week_start: date  # 그 주 일요일(서비스 하루, KST 05시 기준)
    card_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("word_cards.id"), nullable=False))
    basis: str = Field(sa_column=Column(String(16), nullable=False))  # WEEKLY_BASES
    # 꽂아 둔 시각. NULL 이어도 다음 주 월요일 05시부터는 꽂은 것으로 본다(조회할 때 날짜로 계산, QB)
    pinned_at: datetime | None = None
    # 봉투를 처음 연 시각. 카드는 홈에서 정해지기만 해도 행이 생기므로 연 것과 구분한다
    opened_at: datetime | None = None
    created_at: datetime = Field(default_factory=utcnow)
