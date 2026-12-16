"""기준 시간대 헬퍼 (PLAN-HD-001 결정 9: 베타는 KST 고정).

컨테이너·cron 은 UTC 다. DB 타임스탬프는 aware UTC(timestamptz)로 저장하고,
현재 시각 생성은 `utcnow()` 한 곳을 쓴다. "오늘"·연속일 같은 날짜 판정과 표시만
KST 로 바꾸며, 날짜(date) 컬럼은 서비스 하루(KST 05시 시작) 날짜다.
"""

from __future__ import annotations

from datetime import date, datetime, timedelta, timezone
from zoneinfo import ZoneInfo

KST = ZoneInfo("Asia/Seoul")
# 서비스 하루가 시작하는 KST 시각. 새벽 0~5시 읽기·질문은 전날 몫이다 (웹 today.ts 와 같은 값).
DAY_START_HOUR = 5


def utcnow() -> datetime:
    """현재 시각(aware UTC). naive 값은 sqlmodel UTCDateTime 이 DB 바인딩에서 거부한다."""
    return datetime.now(timezone.utc)


def today_kst(now: datetime | None = None) -> date:
    """서비스 하루 기준 오늘 — KST 05:00 에 넘어간다. `now` 는 tz-aware 또는 naive UTC 를 받는다 (테스트 주입용)."""
    current = now or utcnow()
    if current.tzinfo is None:
        current = current.replace(tzinfo=timezone.utc)
    return (current.astimezone(KST) - timedelta(hours=DAY_START_HOUR)).date()


def week_start(day: date) -> date:
    """서비스 하루 `day` 가 속한 주의 첫날(일요일). 한 주는 일요일에 시작한다(DEC-PWA-035, 웹 today.ts weekStartOf 와 같다)."""
    return day - timedelta(days=(day.weekday() + 1) % 7)
