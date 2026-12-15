"""훈독 "함께 읽는 사람들" 1단계 — 익명 숫자 (PLAN-HD-009, API-HD-029).

오늘(KST) 훈독하기(`read`, 연속일과 같은 kind)를 마친 서로 다른 사용자 수를 센다. 미션별 수(`missions`)도 같은 규칙으로
함께 센다 — 홈 실천 카드의 "N명". 별과 같은 STAR_KINDS 중 하나라도 마친 수(`any_count`)는 홈 "오늘 식구 N명" 한 줄이다. 모임·가족·교회·개인 정보는 없다(DEC-PWA-023 ⑧).
threshold 미만이면 숫자를 응답에 싣지 않는다. 홈이 조회할 때마다 집계하지 않도록 날짜별 원시 수를
프로세스 메모리에 짧게(기본 60초) 둔다 — 워커마다 따로 갖는 캐시라 워커 간 값이 잠시 다를 수 있다.
"""

import time
from collections.abc import Callable
from datetime import date

from app.core.common.clock import today_kst
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.hoondok.practice.schemas import (
    STAR_KINDS,
    MissionKind,
    TogetherMissionCount,
    TogetherTodayResponse,
)

TOGETHER_KIND = "read"  # 훈독하기. 연속일(streak) 계산과 같은 kind
# 응답 missions 순서. 기도(pray)는 아직 준비 중이라도 같은 규칙으로 내려보낸다(완료자가 없으면 숨김).
MISSION_ORDER: tuple[MissionKind, ...] = ("meditate", "read", "study", "pray")

# 날짜 → (만료 monotonic 시각, kind → 원시 완료자 수, STAR_KINDS 합집합 수). 날짜가 키라 KST 05시가 지나면 자연히 새 키로 넘어간다.
_CACHE: dict[date, tuple[float, dict[str, int], int]] = {}


def clear_together_cache() -> None:
    """테스트 격리용."""
    _CACHE.clear()


class TogetherService:
    def __init__(
        self,
        repo: MissionLogRepository,
        *,
        min_count: int,
        cache_seconds: float,
        today_fn: Callable[[], date] = today_kst,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self.repo = repo
        self.min_count = min_count
        self.cache_seconds = cache_seconds
        self.today_fn = today_fn
        self.clock = clock

    async def get_today(self) -> TogetherTodayResponse:
        today = self.today_fn()
        counts, any_n = await self._counts(today)
        count = counts.get(TOGETHER_KIND, 0)
        is_shown = count >= self.min_count
        missions = []
        for kind in MISSION_ORDER:
            n = counts.get(kind, 0)
            shown = n >= self.min_count
            missions.append(TogetherMissionCount(kind=kind, count=n if shown else None, is_shown=shown))
        return TogetherTodayResponse(
            date=today,
            count=count if is_shown else None,
            is_shown=is_shown,
            threshold=self.min_count,
            missions=missions,
            any_count=any_n if any_n >= self.min_count else None,
            any_is_shown=any_n >= self.min_count,
        )

    async def _counts(self, today: date) -> tuple[dict[str, int], int]:
        if self.cache_seconds <= 0:
            return await self._read(today)
        now = self.clock()
        cached = _CACHE.get(today)
        if cached and cached[0] > now:
            return cached[1], cached[2]
        counts, any_n = await self._read(today)
        # 지난 날짜 키는 남겨 둘 이유가 없다 — 오늘 키 하나만 유지한다.
        _CACHE.clear()
        _CACHE[today] = (now + self.cache_seconds, counts, any_n)
        return counts, any_n

    async def _read(self, today: date) -> tuple[dict[str, int], int]:
        counts = await self.repo.count_users_by_kind_on(today)
        any_n = await self.repo.count_users_any_on(today, STAR_KINDS)
        return counts, any_n
