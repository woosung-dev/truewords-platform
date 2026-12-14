"""훈독 Pydantic 스키마 — API-HD-001·004·005·009·010·029·095 + 편성 admin API-HD-006~008 (docs/specs/api/hoondok-api.md)."""

import uuid
from datetime import date, datetime, time
from typing import Literal

from pydantic import BaseModel, Field, field_validator

AuthorityGrade = Literal["O1", "O2", "O3", "O4", "O5", "R"]
ReviewStatus = Literal["reviewed", "unverified", "withdrawn"]
TodayStatus = Literal["available", "none", "withdrawn"]
MissionKind = Literal["read", "pray", "study", "meditate"]  # 경로 파라미터 검증 → 알 수 없는 kind 는 422
# 별(연속일·이번 주·누적·월 기록)을 세는 완료 — 훈독하기·말씀 읽기·네 단계 훈독 중 하나. 기도는 세지 않는다.
STAR_KINDS: tuple[MissionKind, ...] = ("read", "study", "meditate")
JeongseongDuration = Literal[7, 21, 40]
JeongseongStatus = Literal["active", "completed", "abandoned"]  # DB 저장 상태
JeongseongState = Literal["upcoming", "active", "completed"]  # 오늘 기준 계산 상태(저장 안 함)
JeongseongClosingWay = Literal["share", "keep"]  # 정성 맺기 — 한 사람에게 건네기 · 나에게 보관
JeongseongClosingSource = Literal["user", "device"]  # device = 예전 기기 기록을 계정으로 한 번 올리기
JEONGSEONG_CLOSING_NOTE_MAX = 40  # 웹 CLOSING_NOTE_MAX_LENGTH 와 같은 값
JEONGSEONG_CLOSINGS_LIMIT = 30  # 맺은 정성 목록에 돌려주는 최대 수(웹 MAX_CLOSINGS 와 같은 값)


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
    """API-HD-029 오늘(KST) 훈독하기를 마친 서로 다른 사용자 수. 익명 전체 집계만 — 사람 정보는 없다.

    완료자가 threshold 미만이면 숫자 자체를 내려보내지 않는다(count=null, is_shown=false).
    """

    date: date
    count: int | None
    is_shown: bool
    threshold: int
    # 미션별 같은 규칙의 익명 수 — 홈 실천 카드의 "N명". 기존 소비자를 위해 기본값을 둔다.
    missions: list[TogetherMissionCount] = Field(default_factory=list)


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
    """API-HD-004. 연속일·최대·누적은 read 기준이며 저장하지 않는다. week 는 월요일 시작 7칸."""

    today: TodayFlags
    streak_days: int
    best_streak_days: int
    total_days: int
    week: list[WeekDay]


class MonthHistoryResponse(BaseModel):
    """API-HD-010. 해당 월의 날 수만큼 WeekDay(read 완료 기준). 미래 날은 항상 false."""

    month: str  # YYYY-MM
    days: list[WeekDay]


# --- 정성 기간 (API-HD-009) ---------------------------------------------------


class JeongseongCreate(BaseModel):
    """POST 본문. started_on 생략 시 오늘(KST), 허용 범위 오늘~오늘+30 은 service 가 422 로 검사한다."""

    topic: str = Field(min_length=1, max_length=40)
    duration_days: JeongseongDuration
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
    # 정성 맺기(API-HD-095)로 맺은 날. 아직 맺지 않았으면 null (마지막 날 맺으면 기간이 끝나기 전에도 채워진다)
    closed_on: date | None = None


class JeongseongLastEnded(BaseModel):
    """최근에 마친 정성 기간(마무리 카드용). 완료한 날 수는 보내지 않는다 — 빠진 날을 계산할 수 없게 한다."""

    id: uuid.UUID
    topic: str
    resolution: str | None
    duration_days: int
    started_on: date
    end_on: date
    # 정성 맺기(API-HD-095)로 맺은 날. 맺었으면 마무리 카드를 띄우지 않는다
    closed_on: date | None = None


class JeongseongCurrentResponse(BaseModel):
    """GET. 진행 중인 기간이 없으면(또는 끝나서 completed 로 정리됐으면) period 는 null.

    last_ended 는 period 가 null 일 때만 채운다 — 가장 최근에 끝난 기간이 7일 안에 끝난 completed 일 때만(abandoned 면 null).
    """

    period: JeongseongPeriodResponse | None = None
    last_ended: JeongseongLastEnded | None = None


class JeongseongClosingInput(BaseModel):
    """API-HD-095 PUT 정성 맺기. 고른 책갈피·지금 마음 한 줄·맺는 방법.

    source=user 면 맺은 날은 서버 오늘(KST)이고 다시 맺으면 덮어쓴다. source=device(예전 기기 기록 올리기)는
    기기에 남은 맺은 날(closed_on)을 받고, 이미 맺은 기간이면 서버 기록을 그대로 둔다.
    """

    card_id: uuid.UUID | None = None
    note: str = Field(default="", max_length=JEONGSEONG_CLOSING_NOTE_MAX)
    way: JeongseongClosingWay
    source: JeongseongClosingSource = "user"
    # source=device 일 때만 쓴다(시작일 ~ 오늘 밖이면 422). source=user 면 무시한다
    closed_on: date | None = None

    @field_validator("note", mode="before")
    @classmethod
    def _strip_note(cls, value: object) -> object:
        # 앞뒤 공백을 지운 뒤 40자를 센다
        return value.strip() if isinstance(value, str) else value


class JeongseongClosingItem(BaseModel):
    """맺은 정성 한 줄. 각오(resolution)는 담지 않는다."""

    period_id: uuid.UUID
    topic: str
    duration_days: int
    started_on: date
    closed_on: date
    card_id: uuid.UUID | None
    note: str
    way: JeongseongClosingWay


class JeongseongClosingList(BaseModel):
    """API-HD-095 GET 맺은 정성(맺은 날 최근 순, 최대 30)."""

    items: list[JeongseongClosingItem]


class JeongseongClosingSaved(BaseModel):
    closing: JeongseongClosingItem
    # source=device 인데 이미 맺은 기간이라 서버 기록을 그대로 둔 경우 true
    kept_existing: bool
