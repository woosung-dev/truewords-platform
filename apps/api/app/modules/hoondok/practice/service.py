"""훈독 Service — 오늘 말씀 조회 · 미션 완료 · 요약 · 월 기록 · 정성 기간(API-HD-009)."""

import calendar
import uuid
from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy.exc import IntegrityError


from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.core.common.clock import today_kst, utcnow
from app.modules.hoondok.practice.jeongseong import compute_progress, period_end
from app.modules.hoondok.models import JeongseongPeriod, MissionLog
from app.modules.hoondok.practice.repository import DailyReadingRepository, JeongseongRepository, MissionLogRepository
from app.modules.hoondok.practice.schemas import (
    JEONGSEONG_CLOSINGS_LIMIT,
    DailyReadingPublic,
    JeongseongClosingInput,
    JeongseongClosingItem,
    JeongseongClosingList,
    JeongseongClosingSaved,
    JeongseongCreate,
    JeongseongCurrentResponse,
    JeongseongLastEnded,
    JeongseongPeriodResponse,
    MissionCompleteResponse,
    MissionKind,
    MonthHistoryResponse,
    STAR_KINDS,
    SummaryResponse,
    TodayFlags,
    TodayReadingResponse,
    WeekDay,
)
from app.modules.hoondok.practice.streak import compute_summary

HISTORY_MIN_YEAR = 2020  # 월 기록 조회 하한. 상한은 올해 + 1
JEONGSEONG_START_WINDOW_DAYS = 30  # 시작일 허용 범위: 오늘 ~ 오늘 + 30
JEONGSEONG_LAST_ENDED_DAYS = 7  # 마무리 카드: end_on 이 오늘 - 7 이후인 completed 만


class HoondokService:
    def __init__(
        self,
        repo: DailyReadingRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        self.repo = repo
        self.today_fn = today_fn

    async def get_today(self) -> TodayReadingResponse:
        """KST 오늘 편성. 없으면 none, 철회면 withdrawn (본문 미노출). 대체 콘텐츠를 만들지 않는다."""
        today = self.today_fn()
        reading = await self.repo.get_by_date(today)
        if reading is None:
            return TodayReadingResponse(date=today, status="none", reading=None)
        if reading.review_status == "withdrawn":
            return TodayReadingResponse(date=today, status="withdrawn", reading=None)
        return TodayReadingResponse(
            date=today,
            status="available",
            reading=DailyReadingPublic.model_validate(reading, from_attributes=True),
        )


class MissionService:
    """API-HD-004·005. 날짜는 서버가 정하므로 소급은 구조상 당일만 가능하다."""

    def __init__(
        self,
        repo: MissionLogRepository,
        readings: DailyReadingRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        self.repo = repo
        self.readings = readings
        self.today_fn = today_fn

    async def complete(self, user_id: uuid.UUID, kind: MissionKind) -> MissionCompleteResponse:
        log = MissionLog(user_id=user_id, mission_date=self.today_fn(), kind=kind)
        try:
            saved = await self.repo.create(log)
        except IntegrityError:
            raise ConflictError(detail="오늘은 이미 완료했어요")
        return MissionCompleteResponse(mission_date=saved.mission_date, kind=kind, completed_at=saved.completed_at)

    async def summary(self, user_id: uuid.UUID) -> SummaryResponse:
        today = self.today_fn()
        kinds_today = await self.repo.kinds_on(user_id, today)
        done_dates = set(await self.repo.list_dates_in(user_id, STAR_KINDS))
        flags = TodayFlags(
            read="read" in kinds_today,
            pray="pray" in kinds_today,
            study="study" in kinds_today,
            meditate="meditate" in kinds_today,
        )
        return compute_summary(done_dates, today, flags, await self._unscheduled_days(done_dates, today))

    async def _unscheduled_days(self, done_dates: set[date], today: date) -> set[date]:
        """첫 완료일~오늘 중 편성 없는 날(행 없음·철회). 연속은 첫 완료일 전으로 이어질 수 없어 그 구간만 한 번에 읽는다."""
        if not done_dates:
            return set()
        start = min(done_dates)
        scheduled = await self.readings.list_scheduled_dates(start, today)
        span = (today - start).days + 1
        return {start + timedelta(days=i) for i in range(span)} - scheduled

    async def history(self, user_id: uuid.UUID, month: str | None) -> MonthHistoryResponse:
        """API-HD-010 월 기록. month 는 라우터가 `YYYY-MM` 형태를 검증하고, 연도 범위는 여기서 422 로 막는다."""
        today = self.today_fn()
        month = month or f"{today:%Y-%m}"
        year, mon = int(month[:4]), int(month[5:7])
        if not HISTORY_MIN_YEAR <= year <= today.year + 1:
            raise InvalidError(
                detail=f"조회 연도는 {HISTORY_MIN_YEAR}~{today.year + 1} 사이여야 해요",
            )
        done_dates = set(await self.repo.list_dates_in(user_id, STAR_KINDS))
        _, days_in_month = calendar.monthrange(year, mon)
        days = [
            WeekDay(date=d, done=(d <= today and d in done_dates))  # 미래 날은 항상 false
            for d in (date(year, mon, i) for i in range(1, days_in_month + 1))
        ]
        return MonthHistoryResponse(month=month, days=days)


class JeongseongService:
    """API-HD-009 정성 기간. 사용자당 active 1건 — 선조회 409 + 부분 unique IntegrityError 폴백 409.

    진행률은 저장하지 않고 mission_logs 의 read 완료일에서 매번 계산한다. active 인데 end_on 을 지난 기간은
    읽는 시점에 completed 로 정리한다(별도 배치 없음).
    """

    def __init__(
        self,
        repo: JeongseongRepository,
        missions: MissionLogRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        self.repo = repo
        self.missions = missions
        self.today_fn = today_fn

    async def get_current(self, user_id: uuid.UUID) -> JeongseongCurrentResponse:
        today = self.today_fn()
        period = await self._resolve_active(user_id, today)
        if period is None:
            return JeongseongCurrentResponse(period=None, last_ended=await self._last_ended(user_id, today))
        # 진행 중·예정 기간이 있으면 마무리 카드를 띄우지 않는다.
        return JeongseongCurrentResponse(period=await self._to_response(period, today))

    async def _last_ended(self, user_id: uuid.UUID, today: date) -> JeongseongLastEnded | None:
        """최근 7일 안에 끝난 completed 기간. 가장 최근에 끝난 기간이 abandoned(그만두기)면 마무리 카드가 없다."""
        period = await self.repo.get_last_ended(user_id)
        if period is None or period.status != "completed":
            return None
        end_on = period_end(period.started_on, period.duration_days)
        if end_on < today - timedelta(days=JEONGSEONG_LAST_ENDED_DAYS):
            return None
        return JeongseongLastEnded(
            id=period.id,
            topic=period.topic,
            resolution=period.resolution,
            duration_days=period.duration_days,
            started_on=period.started_on,
            end_on=end_on,
            closed_on=period.closed_on,
        )

    async def create(self, user_id: uuid.UUID, data: JeongseongCreate) -> JeongseongPeriodResponse:
        today = self.today_fn()
        started_on = data.started_on or today
        if not today <= started_on <= today + timedelta(days=JEONGSEONG_START_WINDOW_DAYS):
            raise InvalidError(
                detail=f"시작일은 오늘부터 {JEONGSEONG_START_WINDOW_DAYS}일 안이어야 해요",
            )
        if await self._resolve_active(user_id, today) is not None:
            raise ConflictError(detail="이미 진행 중인 정성 기간이 있어요")
        period = JeongseongPeriod(
            user_id=user_id,
            topic=data.topic,
            resolution=data.resolution,
            duration_days=data.duration_days,
            started_on=started_on,
            reminder_time=data.reminder_time,
        )
        try:
            saved = await self.repo.create(period)
        except IntegrityError:
            # 동시 생성 경쟁 — 부분 unique 가 잡은 경우도 같은 409.
            raise ConflictError(detail="이미 진행 중인 정성 기간이 있어요")
        return await self._to_response(saved, today)

    async def abandon(self, user_id: uuid.UUID) -> None:
        """DELETE — active 를 abandoned 로. 이미 끝난 기간은 completed 로 정리되므로 404."""
        period = await self._resolve_active(user_id, self.today_fn())
        if period is None:
            raise NotFoundError(detail="진행 중인 정성 기간이 없어요")
        await self._transition(period, "abandoned")

    async def closings(self, user_id: uuid.UUID) -> JeongseongClosingList:
        """API-HD-095 GET 맺은 정성 — 맺은 날 최근 순, 최대 30."""
        rows = await self.repo.list_closed(user_id, JEONGSEONG_CLOSINGS_LIMIT)
        return JeongseongClosingList(items=[_closing_item(p) for p in rows if p.closed_on is not None])

    async def close(
        self, user_id: uuid.UUID, period_id: uuid.UUID, data: JeongseongClosingInput
    ) -> JeongseongClosingSaved:
        """API-HD-095 PUT 정성 맺기. 상태(active·completed·abandoned)는 따지지 않는다 — 마지막 날 맺기, 끝난 뒤 맺기,
        쉬고 맺기(웹이 DELETE 뒤 부른다)가 모두 같은 저장이다. 시작 전 기간은 409.

        source=device 는 이미 맺은 기간이면 그대로 두고(kept_existing), 맺은 날은 기기 값(시작일~오늘)을 쓴다.
        """
        today = self.today_fn()
        period = await self.repo.get_mine(user_id, period_id)
        if period is None:
            raise NotFoundError(detail="정성을 찾을 수 없어요")
        if period.started_on > today:
            raise ConflictError(detail="시작하지 않은 정성은 맺을 수 없어요")
        if data.source == "device" and period.closed_on is not None:
            return JeongseongClosingSaved(closing=_closing_item(period), kept_existing=True)
        closed_on = today
        if data.source == "device":
            if data.closed_on is None or not period.started_on <= data.closed_on <= today:
                raise InvalidError(detail="맺은 날이 정성 기간과 맞지 않아요")
            closed_on = data.closed_on
        period.closed_on = closed_on
        period.closing_card_id = data.card_id
        period.closing_note = data.note or None
        period.closing_way = data.way
        period.updated_at = utcnow()
        saved = await self.repo.save(period)
        return JeongseongClosingSaved(closing=_closing_item(saved), kept_existing=False)

    async def _resolve_active(self, user_id: uuid.UUID, today: date) -> JeongseongPeriod | None:
        """active 기간을 돌려주되, end_on 을 지났으면 completed 로 기록하고 None."""
        period = await self.repo.get_active(user_id)
        if period is None:
            return None
        if today > period.started_on + timedelta(days=period.duration_days - 1):
            await self._transition(period, "completed")
            return None
        return period

    async def _transition(self, period: JeongseongPeriod, to_status: str) -> None:
        now = utcnow()
        period.status = to_status
        period.ended_at = now
        period.updated_at = now
        await self.repo.save(period)

    async def _to_response(self, period: JeongseongPeriod, today: date) -> JeongseongPeriodResponse:
        read_dates = set(await self.missions.list_dates(period.user_id, "read"))
        return JeongseongPeriodResponse(
            id=period.id,
            topic=period.topic,
            resolution=period.resolution,
            duration_days=period.duration_days,
            started_on=period.started_on,
            reminder_time=period.reminder_time,
            status=period.status,
            progress=compute_progress(period.started_on, period.duration_days, read_dates, today),
            closed_on=period.closed_on,
        )


def _closing_item(period: JeongseongPeriod) -> JeongseongClosingItem:
    assert period.closed_on is not None
    return JeongseongClosingItem(
        period_id=period.id,
        topic=period.topic,
        duration_days=period.duration_days,
        started_on=period.started_on,
        closed_on=period.closed_on,
        card_id=period.closing_card_id,
        note=period.closing_note or "",
        way="share" if period.closing_way == "share" else "keep",
    )
