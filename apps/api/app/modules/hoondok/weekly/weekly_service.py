"""이번 주 책갈피 (API-HD-134~137, DEC-PWA-035, ENT-HD-039).

- 한 주는 일요일에 시작한다(clock.week_start). 주는 언제나 서버 오늘(today_fn)로 정하고 클라이언트 날짜를 받지 않는다.
- 카드는 기기가 관심·정성 주제로 고른다. 서버는 그 주에 처음 넣은 카드만 지키고(있으면 그 행을 돌려준다) 받은 기록
  (card_receipts)도 함께 남긴다. 고른 이유는 종류만 저장한다.
- 지난주 책갈피는 "정원에 꽂아 두기"(API-HD-136)를 누르거나 다음 주 월요일 05시가 지나면 꽂힌 것으로 본다(QB) — 조회할 때
  날짜로 계산하고 따로 도는 작업은 없다.
- 엮인 줄은 저장하지 않고 그 주 네 단계 훈독 기록에서 계산한다. 별이 켜진 날은 연속일·하늘과 같은 기준(practice.stars)이다.
"""

import uuid
from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow, week_start
from app.core.errors import NotFoundError
from app.modules.hoondok.cards.cards_schemas import CardPublic
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.cards.topics import CARD_TOPIC_TAGS
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.models import JeongseongPeriod
from app.modules.hoondok.practice.jeongseong import period_end
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.hoondok.weekly.weekly_repository import WeeklyBookmarkRepository
from app.modules.hoondok.weekly.weekly_schemas import (
    WeeklyBookmarkHistory,
    WeeklyBookmarkPick,
    WeeklyBookmarkResponse,
    WeeklyBookmarkWeek,
    WovenLine,
)
from app.modules.hoondok.weekly_bookmark_models import WeeklyBookmarkRow

NO_LAST_WEEK = "꽂아 둘 지난주 말씀 카드가 없어요"
NO_THIS_WEEK = "아직 이번 주 말씀 카드가 없어요"
WEEK = timedelta(days=7)


def _days(start: date) -> list[date]:
    return [start + timedelta(days=i) for i in range(7)]


def auto_pinned(start: date, today: date) -> bool:
    """다음 주 월요일(서비스 하루, 05시 시작)부터는 누르지 않아도 꽂힌 것으로 본다(QB)."""
    return today >= start + timedelta(days=8)


def topics_in_progress(periods: list[JeongseongPeriod], day: date) -> list[str]:
    """그날 진행 중이던 정성 주제 중 책갈피 주제 태그만(QD 대신 쓰기).

    개인 정성 topic 은 선택지 라벨을 " · " 로 이은 값이라 나눠 태그만 남긴다. 공식 정성 topic 은 공식 이름이라 보통 걸러진다.
    그만둔·마친 기간은 끝난 날(ended_at 의 서비스 하루)까지만 진행 중으로 본다.
    """
    topics: list[str] = []
    for period in periods:
        last = period_end(period.started_on, period.duration_days)
        if period.ended_at is not None:
            last = min(last, today_kst(period.ended_at))
        if not period.started_on <= day <= last:
            continue
        topics += [tag for tag in period.topic.split(" · ") if tag in CARD_TOPIC_TAGS]
    return topics


def pinned_on(row: WeeklyBookmarkRow | None, start: date, today: date) -> date | None:
    """꽂힌 날 — 누른 시각의 서비스 하루, 누르지 않았으면 자동으로 꽂힌 다음 주 월요일."""
    if row is None:
        return None
    if row.pinned_at is not None:
        return today_kst(row.pinned_at)
    return start + timedelta(days=8) if auto_pinned(start, today) else None


class WeeklyBookmarkService:
    def __init__(
        self,
        repo: WeeklyBookmarkRepository,
        cards: CardService,
        records: MeditationRecordService,
        missions: MissionLogRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        # 리포들은 같은 요청 세션을 쓴다
        self.repo = repo
        self.cards = cards
        self.records = records
        self.missions = missions
        self.today_fn = today_fn

    async def _weeks(
        self, user_id: uuid.UUID, starts: list[date], rows: dict[date, WeeklyBookmarkRow], today: date
    ) -> list[WeeklyBookmarkWeek]:
        """주마다 카드·엮인 줄·별을 붙인다. 기록·별은 한 번씩만 읽는다."""
        cards: dict[uuid.UUID, CardPublic] = await self.cards.visible({row.card_id for row in rows.values()})
        days = [day for start in starts for day in _days(start)]
        lines = await self.records.woven_lines(user_id, days)
        stars = set(await self.missions.list_star_dates(user_id))
        weeks = []
        for start in starts:
            row = rows.get(start)
            span = _days(start)
            pinned_day = pinned_on(row, start, today)
            weeks.append(
                WeeklyBookmarkWeek(
                    week_start=start,
                    card=cards.get(row.card_id) if row else None,
                    basis=row.basis if row else None,  # pyright: ignore[reportArgumentType]
                    opened=row is not None and row.opened_at is not None,
                    pinned=pinned_day is not None,
                    pinned_on=pinned_day,
                    lines=[
                        WovenLine(open_date=day, text=lines[day][0], work_title=lines[day][1])
                        for day in span
                        if day in lines
                    ],
                    star_dates=[day for day in span if day in stars],
                )
            )
        return weeks

    async def get(self, user_id: uuid.UUID) -> WeeklyBookmarkResponse:
        """API-HD-134 이번 주와 지난주."""
        today = self.today_fn()
        this = week_start(today)
        last = this - WEEK
        rows = await self.repo.weeks(user_id, [last, this])
        last_week, this_week = await self._weeks(user_id, [last, this], rows, today)
        return WeeklyBookmarkResponse(
            today=today,
            this_week=this_week,
            last_week=last_week,
            last_week_topics=await self._woven_topics(user_id, [line.open_date for line in last_week.lines]),
            has_pinned_week=await self.repo.has_pinned(user_id, auto_until=today - timedelta(days=8)),
        )

    async def _woven_topics(self, user_id: uuid.UUID, days: list[date]) -> list[str]:
        """엮은 날들의 편성 주제(QD). 주제가 없는 날은 그날 진행 중이던 정성 주제로 대신한다. 날짜순, 중복 없이."""
        if not days:
            return []
        scheduled = await self.repo.schedule_topics(days)
        missing = [day for day in days if day not in scheduled]
        periods = await self.repo.periods_started_by(user_id, max(missing)) if missing else []
        topics: list[str] = []
        for day in sorted(days):
            for topic in [scheduled[day]] if day in scheduled else topics_in_progress(periods, day):
                if topic not in topics:
                    topics.append(topic)
        return topics

    async def pick(self, user_id: uuid.UUID, data: WeeklyBookmarkPick) -> WeeklyBookmarkResponse:
        """API-HD-135 이번 주 카드 넣기 — 없을 때만 넣고, 있으면 그대로 둔다(멱등). 넣었으면 받은 기록도 남긴다."""
        this = week_start(self.today_fn())
        if this not in await self.repo.weeks(user_id, [this]):
            await self.cards.get_card(data.card_id)  # 공개 카드가 아니면 404
            try:
                await self.repo.save(
                    WeeklyBookmarkRow(user_id=user_id, week_start=this, card_id=data.card_id, basis=data.basis)
                )
            except IntegrityError:
                # 같은 사용자의 동시 요청이 먼저 넣었다 — 그 행을 돌려준다
                if this not in await self.repo.weeks(user_id, [this]):
                    raise
            else:
                await self.cards.receive(user_id, data.card_id)
        return await self.get(user_id)

    async def pin(self, user_id: uuid.UUID) -> WeeklyBookmarkResponse:
        """API-HD-136 지난주를 정원에 꽂아 두기(멱등). 처음 누른 시각을 유지하고, 이미 자동으로 꽂힌 주는 바꾸지 않는다."""
        today = self.today_fn()
        last = week_start(today) - WEEK
        row = (await self.repo.weeks(user_id, [last])).get(last)
        if row is None:
            raise NotFoundError(NO_LAST_WEEK)
        if row.pinned_at is None and not auto_pinned(last, today):
            row.pinned_at = utcnow()
            await self.repo.save(row)
        return await self.get(user_id)

    async def open(self, user_id: uuid.UUID) -> WeeklyBookmarkResponse:
        """API-HD-156 이번 주 봉투를 열었다고 남기기(멱등). 처음 연 시각을 유지한다."""
        this = week_start(self.today_fn())
        row = (await self.repo.weeks(user_id, [this])).get(this)
        if row is None:
            raise NotFoundError(NO_THIS_WEEK)
        if row.opened_at is None:
            row.opened_at = utcnow()
            await self.repo.save(row)
        return await self.get(user_id)

    async def history(self, user_id: uuid.UUID, before: date | None, limit: int) -> WeeklyBookmarkHistory:
        """API-HD-137 꽂아 둔 지난 주들, 최근 주부터. before 는 그 주(week_start) 미만."""
        today = self.today_fn()
        this = week_start(today)
        cursor = min(before, this) if before else this
        rows = await self.repo.pinned_page(user_id, cursor, today - timedelta(days=8), limit + 1)
        more = len(rows) > limit
        rows = rows[:limit]
        items = await self._weeks(user_id, [row.week_start for row in rows], {r.week_start: r for r in rows}, today)
        return WeeklyBookmarkHistory(items=items, next_before=rows[-1].week_start if more else None)
