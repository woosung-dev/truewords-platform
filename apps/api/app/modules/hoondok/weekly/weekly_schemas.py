"""이번 주 책갈피 계약 (API-HD-134~137, DEC-PWA-035)."""

import uuid
from datetime import date
from typing import Literal

from pydantic import BaseModel

from app.modules.hoondok.cards.cards_schemas import CardPublic

WeeklyBasis = Literal["jeongseong", "woven", "general", "legacy"]
# 기기가 넣을 수 있는 이유. legacy 는 card_receipts 이관에만 쓴다
WeeklyPickBasis = Literal["jeongseong", "woven", "general"]


class WovenLine(BaseModel):
    """그날 엮인 줄 — 남긴 카드 문장, 없으면 첫 밑줄. 원문 권리가 없는 날은 줄이 없다."""

    open_date: date
    text: str
    work_title: str  # 그 글의 책 이름(content_rights.work_title)


class WeeklyBookmarkWeek(BaseModel):
    """한 주(일요일 시작) 책갈피. 넣은 카드가 없거나 지금 공개되지 않은 카드면 card=null 이다."""

    week_start: date
    card: CardPublic | None
    basis: WeeklyBasis | None  # null = 아직 넣지 않음
    opened: bool  # 그 주 봉투를 열었다(API-HD-156)
    pinned: bool  # 꽂아 두기를 눌렀거나 다음 주 월요일 05시가 지났다
    # 꽂힌 날(서비스 하루). 누른 날, 누르지 않았으면 다음 주 월요일. 꽂히지 않았으면 null
    pinned_on: date | None
    lines: list[WovenLine]  # 날짜순
    star_dates: list[date]  # 별이 켜진 날(훈독을 마친 날), 날짜순


class WeeklyBookmarkResponse(BaseModel):
    """API-HD-134·135·136·156 응답."""

    today: date
    this_week: WeeklyBookmarkWeek
    last_week: WeeklyBookmarkWeek
    # 지난주 엮은 날들의 편성 주제(QD). 편성 주제가 생기기 전까지는 빈 배열이다
    last_week_topics: list[str]
    has_pinned_week: bool  # 꽂아 둔 주가 하나라도 있다(QC)


class WeeklyBookmarkPick(BaseModel):
    """API-HD-135 본문. 주는 서버가 오늘 날짜로 정한다."""

    card_id: uuid.UUID
    basis: WeeklyPickBasis


class WeeklyBookmarkHistory(BaseModel):
    """API-HD-137 정원 "지난 주들" — 꽂아 둔 주, 최근 주부터. next_before 로 이어 읽는다."""

    items: list[WeeklyBookmarkWeek]
    next_before: date | None
