"""훈독 Pydantic 스키마 — API-HD-001·004·005·009·010·029 + 편성 admin API-HD-006~008 (docs/specs/api/hoondok-api.md)."""

import uuid
from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.hoondok.cards.cards_schemas import CardReceiptItem

AuthorityGrade = Literal["O1", "O2", "O3", "O4", "O5", "R"]
ReviewStatus = Literal["reviewed", "unverified", "withdrawn"]
TodayStatus = Literal["available", "none", "withdrawn"]
MissionKind = Literal["read", "pray", "study", "meditate"]  # 경로 파라미터 검증 → 알 수 없는 kind 는 422
JEONGSEONG_MIN_DAYS = 1
JEONGSEONG_MAX_DAYS = 365  # 직접 정하기 1~365일(DEC-PWA-037 D13-2 [가정]). 7·21·40 은 화면 프리셋일 뿐이다
JeongseongStatus = Literal["active", "completed", "abandoned"]  # DB 저장 상태
JeongseongState = Literal["upcoming", "active", "completed"]  # 오늘 기준 계산 상태(저장 안 함)
ClosingWay = Literal["share", "keep"]  # 마치기에서 고른 길 — 보내기 · 간직하기
CLOSING_NOTE_MAX = 40  # 웹 CLOSING_NOTE_MAX_LENGTH 와 같은 값


class DailyReadingPublic(BaseModel):
    """공개 필드만. source_note·chunk_id·타임스탬프는 내지 않는다."""

    id: uuid.UUID
    reading_date: date
    title: str
    body: str
    speaker: str
    spoken_on: str | None
    work_title: str
    edition: str | None
    authority_grade: AuthorityGrade
    review_status: ReviewStatus
    estimated_minutes: int


class TodayReadingResponse(BaseModel):
    """항상 200. 편성이 없거나 철회됐으면 status 로만 알린다 (AC-016-04)."""

    date: date
    status: TodayStatus
    reading: DailyReadingPublic | None = None


class TogetherMissionCount(BaseModel):
    """미션 하나의 오늘 완료자 수. threshold 미만이면 count=null."""

    kind: MissionKind
    count: int | None
    is_shown: bool


class TogetherTodayResponse(BaseModel):
    """API-HD-029 오늘(KST) 훈독한(별이 켜진, practice.stars) 서로 다른 사용자 수. 익명 전체 집계만 — 사람 정보는 없다.

    완료자가 threshold 미만이면 숫자 자체를 내려보내지 않는다(count=null, is_shown=false).
    """

    date: date
    count: int | None
    is_shown: bool
    threshold: int
    # 미션별 같은 규칙의 익명 수 — 홈 실천 카드의 "N명". 기존 소비자를 위해 기본값을 둔다.
    missions: list[TogetherMissionCount] = Field(default_factory=list)
    # 별이 켜진 서로 다른 사용자 수(count 와 같은 값) — 홈 "오늘 식구 N명" 한 줄.
    # 같은 threshold 규칙으로 미만이면 null. 기존 소비자를 위해 기본값을 둔다.
    any_count: int | None = None
    any_is_shown: bool = False


class MissionCompleteResponse(BaseModel):
    """API-HD-005 201. mission_date 는 서버가 KST 로 정한 날짜다."""

    mission_date: date
    kind: MissionKind
    completed_at: datetime


class TodayFlags(BaseModel):
    read: bool = False
    pray: bool = False
    study: bool = False
    meditate: bool = False


class WeekDay(BaseModel):
    date: date
    done: bool


class SummaryResponse(BaseModel):
    """API-HD-004. 연속일·최대·누적은 별(practice.stars) 기준이며 저장하지 않는다. week 는 일요일 시작 7칸(DEC-PWA-035)."""

    today: TodayFlags
    streak_days: int
    best_streak_days: int
    total_days: int
    week: list[WeekDay]


class MonthHistoryResponse(BaseModel):
    """API-HD-010. 해당 월의 날 수만큼 WeekDay(별 기준). 미래 날은 항상 false."""

    month: str  # YYYY-MM
    days: list[WeekDay]


# --- 정성 기간 (API-HD-009) ---------------------------------------------------


class JeongseongCreate(BaseModel):
    """POST 본문. started_on 생략 시 오늘(KST), 허용 범위 오늘~오늘+30 은 service 가 422 로 검사한다."""

    topic: str = Field(min_length=1, max_length=40)
    duration_days: int = Field(ge=JEONGSEONG_MIN_DAYS, le=JEONGSEONG_MAX_DAYS)
    started_on: date | None = None
    reminder_time: time | None = None  # 사용 중단 — 알림 시각은 notification_preferences.read_time
    resolution: str | None = Field(default=None, max_length=50)  # 나의 각오(선택). 수정 API 는 없다

    @field_validator("topic", mode="before")
    @classmethod
    def _strip_topic(cls, value: object) -> object:
        # 앞뒤 공백을 지운 뒤 min_length=1 이 적용되게 한다 — "   " 는 422.
        return value.strip() if isinstance(value, str) else value

    @field_validator("resolution", mode="before")
    @classmethod
    def _strip_resolution(cls, value: object) -> object:
        # 앞뒤 공백을 지운 뒤 50자를 센다. 비었으면 각오 없음(null).
        if isinstance(value, str):
            return value.strip() or None
        return value


class JeongseongProgress(BaseModel):
    """저장하지 않는 계산값(hoondok/jeongseong.py). missed 는 어제까지만 센다."""

    end_on: date
    done_days: int
    missed_days: int
    remaining_days: int
    percent: int
    state: JeongseongState


class JeongseongPeriodResponse(BaseModel):
    id: uuid.UUID
    topic: str
    resolution: str | None
    duration_days: int
    started_on: date
    reminder_time: time | None
    status: JeongseongStatus
    progress: JeongseongProgress


class JeongseongLastEnded(BaseModel):
    """최근에 마친 정성 기간(마무리 카드용). 완료한 날 수는 보내지 않는다 — 빠진 날을 계산할 수 없게 한다."""

    id: uuid.UUID
    topic: str
    resolution: str | None
    duration_days: int
    started_on: date
    end_on: date


class JeongseongOfficialPeriod(BaseModel):
    """함께하는 공식 정성(ENT-HD-038) 참여 — API-HD-133 응답·API-HD-009 GET 의 official.

    시작일·기간·일차는 공식 정성 기준이다. joined_on(함께한 날) 앞의 날은 진행률에 세지 않는다.
    """

    id: uuid.UUID  # 참여 행(jeongseong_periods) id — 맺기(API-HD-097~099)에 쓴다
    official_id: uuid.UUID
    name: str
    intro: str
    notice_url: str | None
    duration_days: int
    started_on: date
    joined_on: date
    status: JeongseongStatus
    today_day: int | None  # 오늘 공식 일차. 시작 전이면 null
    progress: JeongseongProgress


class JeongseongCurrentResponse(BaseModel):
    """GET. 진행 중인 개인 기간이 없으면(또는 끝나서 completed 로 정리됐으면) period 는 null.

    last_ended 는 period 가 null 일 때만 채운다 — 가장 최근에 끝난 개인 기간이 7일 안에 끝난 completed 일 때만(abandoned 면 null).
    official 은 함께하는 공식 정성(개인 기간과 따로 1건) — 없으면 null.
    """

    period: JeongseongPeriodResponse | None = None
    last_ended: JeongseongLastEnded | None = None
    official: JeongseongOfficialPeriod | None = None


# --- 정성 맺기 (API-HD-097~099) ------------------------------------------------


class JeongseongClosingInput(BaseModel):
    """PUT 본문. closed_on 은 기기 기록을 올릴 때만 보낸다(없으면 서버 훈독 날짜 오늘). 범위는 service 가 422 로 검사한다."""

    note: str = Field(default="", max_length=CLOSING_NOTE_MAX)  # 지금 마음 한 줄. 빈 문자열 허용
    card_id: uuid.UUID | None = None  # 고른 책갈피. 받은 장이 없던 기간이면 null
    way: ClosingWay
    closed_on: date | None = None

    @field_validator("note", mode="before")
    @classmethod
    def _strip_note(cls, value: object) -> object:
        # 웹 addClosing 처럼 앞뒤 공백을 지운 뒤 40자를 센다.
        return value.strip() if isinstance(value, str) else value


class JeongseongClosingItem(BaseModel):
    """API-HD-098 한 줄. ended_on 은 기간 끝날과 맺은 날 중 이른 날(이른 맺기면 맺은 날)이다."""

    period_id: uuid.UUID
    topic: str
    duration_days: int
    started_on: date
    ended_on: date
    closed_on: date
    note: str


class JeongseongClosingSaved(JeongseongClosingItem):
    """API-HD-097 응답 — 저장된 맺기."""

    card_id: uuid.UUID | None
    way: ClosingWay


class JeongseongClosingListResponse(BaseModel):
    """API-HD-098 맺은 정성 전부, 최근 맺은 순. 개수·연속 필드는 두지 않는다."""

    items: list[JeongseongClosingItem]


class JeongseongClosingDetail(JeongseongClosingItem):
    """API-HD-099. card 는 고른 책갈피(없거나 더는 공개되지 않으면 null), received 는 그 기간(started_on~ended_on)에
    받은 책갈피를 받은 날 순으로 — 웹 closingCandidates 와 같다."""

    resolution: str | None
    way: ClosingWay
    card: CardReceiptItem | None
    received: list[CardReceiptItem]
