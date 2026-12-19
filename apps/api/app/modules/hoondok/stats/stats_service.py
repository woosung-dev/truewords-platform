"""관리자 오늘 운영 요약 (API-HD-073).

판정은 사용자 화면과 같은 규칙을 따른다 — AI 훈독은 오늘 편성 + 본문 있음 + 권리(허용·전문),
책갈피는 `pick_today_card`(고정 → 회전). 규칙이 바뀌면 이 요약도 같은 함수를 쓰므로 함께 바뀐다.
"""

from collections.abc import Callable
from datetime import date, timedelta

from app.core.common.clock import utcnow
from app.modules.hoondok.ai_daily_models import AiDailyContent
from app.modules.hoondok.cards.cards_service import pick_today_card
from app.modules.hoondok.content_admin.ai_daily_service import VOLUME
from app.modules.hoondok.models import JEONGSEONG_DURATIONS, WordCard
from app.modules.hoondok.stats.stats_repository import HoondokStatsRepository
from app.modules.hoondok.stats.stats_schemas import (
    StatsAiDailyCheck,
    StatsCardCheck,
    CardCheckStatus,
    StatsDayPair,
    HoondokTodayStats,
    StatsJeongseong,
    StatsPushCheck,
    StatsQueue,
    StatsChecks,
    StatsMetrics,
    WeekAiDaily,
    StatsWeekDay,
)

WEEK_DAYS = 7


def _title(row: AiDailyContent) -> str | None:
    title = (row.draft or {}).get("title")
    return title if isinstance(title, str) and title.strip() else None


def card_status(cards: list[WordCard], day: date) -> CardCheckStatus:
    card = pick_today_card(cards, day)
    if card is None:
        return "none"
    return "pinned" if card.pinned_on == day else "rotation"


class HoondokStatsService:
    def __init__(self, repo: HoondokStatsRepository, today_fn: Callable[[], date]) -> None:
        self.repo = repo
        self.today_fn = today_fn

    async def today(self) -> HoondokTodayStats:
        today = self.today_fn()
        yesterday = today - timedelta(days=1)
        last = today + timedelta(days=WEEK_DAYS - 1)

        scheduled = await self.repo.ai_daily_between(today, last)
        right = await self.repo.right_for(VOLUME)
        has_right = bool(right and right.allows_full_text)
        cards = await self.repo.active_cards()

        week: list[StatsWeekDay] = []
        for offset in range(WEEK_DAYS):
            day = today + timedelta(days=offset)
            ai: WeekAiDaily = "ready" if day in scheduled else "empty"
            week.append(StatsWeekDay(date=day, ai_daily=ai, card=card_status(cards, day)))

        durations = await self.repo.active_jeongseong_by_duration()
        # 프리셋 7·21·40 은 0 이어도 두고, 직접 정한 기간은 있는 것만 더한다 — total 이 칸의 합과 같다
        by_duration = {str(d): durations.get(d, 0) for d in sorted({*JEONGSEONG_DURATIONS, *durations})}

        return HoondokTodayStats(
            date=today,
            generated_at=utcnow(),
            checks=StatsChecks(
                ai_daily=self._ai_daily_check(scheduled.get(today), has_right),
                card=StatsCardCheck(status=card_status(cards, today), active_count=len(cards)),
                push=StatsPushCheck(
                    sent_today=await self.repo.push_sent_on(today),
                    failing=await self.repo.push_failing(),
                    enabled_users=await self.repo.push_enabled_users(),
                ),
            ),
            week=week,
            queue=StatsQueue(
                ai_daily_failed=await self.repo.ai_daily_failed(),
                ai_daily_empty_days=sum(1 for d in week if d.ai_daily == "empty"),
                questions_pending=await self.repo.questions_pending(),
                summaries_in_review=await self.repo.summaries_in_review(),
                rights_pending=await self.repo.rights_pending(),
                ingest_failed=await self.repo.ingest_failed(),
            ),
            today=StatsMetrics(
                read_users=StatsDayPair(
                    today=await self.repo.read_users_on(today),
                    yesterday=await self.repo.read_users_on(yesterday),
                ),
                ai_questions=StatsDayPair(
                    today=await self.repo.ask_used_on(today),
                    yesterday=await self.repo.ask_used_on(yesterday),
                ),
                jeongseong=StatsJeongseong(total=sum(by_duration.values()), by_duration=by_duration),
            ),
        )

    @staticmethod
    def _ai_daily_check(row: AiDailyContent | None, has_right: bool) -> StatsAiDailyCheck:
        if row is None:
            return StatsAiDailyCheck(status="missing")
        title = _title(row)
        # 사용자 화면(/hoondok/ai-daily/today)은 본문이 비었거나 권리가 없으면 글을 숨긴다
        status = "published" if has_right and row.draft else "no_right"
        return StatsAiDailyCheck(status=status, title=title, location_label=row.location_label)
