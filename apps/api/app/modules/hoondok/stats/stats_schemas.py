"""관리자 오늘 운영 요약 (API-HD-073). 개수만 내보낸다 — 사용자 식별자·본문은 넣지 않는다."""

from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel

AiDailyCheckStatus = Literal["published", "missing", "no_right"]
CardCheckStatus = Literal["pinned", "rotation", "none"]
WeekAiDaily = Literal["ready", "empty"]


class StatsAiDailyCheck(BaseModel):
    """오늘 사용자에게 AI 훈독이 보이는지. `no_right` 는 편성했지만 권리 기준(허용·전문)을 못 넘어 숨는 경우다."""

    status: AiDailyCheckStatus
    title: str | None = None
    location_label: str | None = None


class StatsCardCheck(BaseModel):
    status: CardCheckStatus
    active_count: int


class StatsPushCheck(BaseModel):
    sent_today: int  # 오늘 보낸 구독(기기) 수
    failing: int  # 실패가 쌓인 구독 수
    enabled_users: int  # 훈독 알림을 켠 사용자 수


class StatsChecks(BaseModel):
    ai_daily: StatsAiDailyCheck
    card: StatsCardCheck
    push: StatsPushCheck


class StatsWeekDay(BaseModel):
    date: date
    ai_daily: WeekAiDaily
    card: CardCheckStatus


class StatsQueue(BaseModel):
    ai_daily_failed: int
    ai_daily_empty_days: int  # 오늘부터 7일 중 편성이 빈 날 수
    questions_pending: int
    summaries_in_review: int  # draft + review
    rights_pending: int
    ingest_failed: int  # 적재 실패 파일 수(적재 현황과 같은 정의)


class StatsDayPair(BaseModel):
    today: int
    yesterday: int


class StatsJeongseong(BaseModel):
    total: int
    by_duration: dict[str, int]  # "7"·"21"·"40"(늘 있음) + 직접 정한 기간(있을 때만) → 진행 중 수, 기간 오름차순


class StatsMetrics(BaseModel):
    read_users: StatsDayPair
    ai_questions: StatsDayPair
    jeongseong: StatsJeongseong


class HoondokTodayStats(BaseModel):
    date: date
    generated_at: datetime
    checks: StatsChecks
    week: list[StatsWeekDay]
    queue: StatsQueue
    today: StatsMetrics
