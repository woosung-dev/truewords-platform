"""훈독 Service — 오늘 말씀 조회 · 미션 완료 · 요약 · 월 기록 · 정성 기간(API-HD-009)."""

import calendar
import uuid
from collections.abc import Callable
from datetime import date, timedelta
from typing import cast

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.hoondok.cards.cards_schemas import CardReceiptItem
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.models import JeongseongClosing, JeongseongPeriod, MissionLog
from app.modules.hoondok.practice.jeongseong import compute_progress, official_day, period_end
from app.modules.hoondok.practice.repository import (
    DailyReadingRepository,
    JeongseongClosingRepository,
    JeongseongRepository,
    MissionLogRepository,
)
from app.modules.hoondok.practice.schemas import (
    DailyReadingPublic,
    JeongseongClosingDetail,
    JeongseongClosingInput,
    JeongseongClosingItem,
    JeongseongClosingListResponse,
    JeongseongClosingSaved,
    JeongseongCreate,
    JeongseongCurrentResponse,
    JeongseongLastEnded,
    JeongseongOfficialPeriod,
    JeongseongPeriodResponse,
    JeongseongStatus,
    MissionCompleteResponse,
    MissionKind,
    MonthHistoryResponse,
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
        except IntegrityError as exc:
            raise ConflictError(detail="오늘은 이미 완료했어요") from exc
        return MissionCompleteResponse(mission_date=saved.mission_date, kind=kind, completed_at=saved.completed_at)

    async def summary(self, user_id: uuid.UUID) -> SummaryResponse:
        today = self.today_fn()
        kinds_today = await self.repo.kinds_on(user_id, today)
        done_dates = set(await self.repo.list_star_dates(user_id))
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
        done_dates = set(await self.repo.list_star_dates(user_id))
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
        official = await self.official_response(user_id, today)
        period = await self._resolve_active(user_id, today)
        if period is None:
            return JeongseongCurrentResponse(
                period=None, last_ended=await self._last_ended(user_id, today), official=official
            )
        # 진행 중·예정 기간이 있으면 마무리 카드를 띄우지 않는다.
        return JeongseongCurrentResponse(period=await self._to_response(period, today), official=official)

    async def official_response(self, user_id: uuid.UUID, today: date) -> JeongseongOfficialPeriod | None:
        """함께하는 공식 정성 참여(끝났으면 정리하고 None)."""
        period = await self.resolve_official(user_id, today)
        return None if period is None else await self.to_official_response(period, today)

    async def resolve_official(self, user_id: uuid.UUID, today: date) -> JeongseongPeriod | None:
        """active 공식 정성 참여. 끝날을 지났으면 completed 로 정리하고 정원의 마친 정성에 남긴 뒤 None."""
        period = await self.repo.get_active_official(user_id)
        if period is None:
            return None
        end_on = period_end(period.started_on, period.duration_days)
        if today > end_on:
            await self.repo.add_closing_if_missing(period, end_on)
            try:
                await self._transition(period, "completed")
            except IntegrityError:
                # 같은 사람의 다른 요청이 먼저 마친 기록을 남겼다(홈·정원 동시 조회) — 그쪽이 정리했으니 그대로 둔다.
                # 저장소가 롤백해 세션의 객체가 만료됐으므로 period 는 더 읽지 않는다.
                pass
            return None
        return period

    async def to_official_response(self, period: JeongseongPeriod, today: date) -> JeongseongOfficialPeriod:
        official = await self.repo.get_official(period.official_id) if period.official_id else None
        if official is None:  # FK 라 생기지 않는다 — 생기면 데이터 오류
            raise NotFoundError(detail="공식 정성을 찾을 수 없어요")
        joined_on = max(period.started_on, today_kst(period.created_at))
        read_dates = set(await self.missions.list_star_dates(period.user_id))
        return JeongseongOfficialPeriod(
            id=period.id,
            official_id=official.id,
            name=official.name,
            intro=official.intro,
            notice_url=official.notice_url,
            duration_days=period.duration_days,
            started_on=period.started_on,
            joined_on=joined_on,
            status=cast(JeongseongStatus, period.status),
            today_day=official_day(period.started_on, period.duration_days, today),
            progress=compute_progress(
                period.started_on, period.duration_days, read_dates, today, counted_from=joined_on
            ),
        )

    async def leave_official(self, user_id: uuid.UUID) -> None:
        """API-HD-138 공식 정성 그만하기(abandoned). 함께하지 않았거나 이미 끝났으면 404."""
        period = await self.resolve_official(user_id, self.today_fn())
        if period is None:
            raise NotFoundError(detail="함께하는 공식 정성이 없어요")
        await self._transition(period, "abandoned")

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
        except IntegrityError as exc:
            # 동시 생성 경쟁 — 부분 unique 가 잡은 경우도 같은 409.
            raise ConflictError(detail="이미 진행 중인 정성 기간이 있어요") from exc
        return await self._to_response(saved, today)

    async def abandon(self, user_id: uuid.UUID) -> None:
        """DELETE — active 를 abandoned 로. 이미 끝난 기간은 completed 로 정리되므로 404."""
        period = await self._resolve_active(user_id, self.today_fn())
        if period is None:
            raise NotFoundError(detail="진행 중인 정성 기간이 없어요")
        await self._transition(period, "abandoned")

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
        # 정성 일차도 별과 같은 기준이다 — 전환일까지의 훈독하기 날도 계속 센다
        read_dates = set(await self.missions.list_star_dates(period.user_id))
        return JeongseongPeriodResponse(
            id=period.id,
            topic=period.topic,
            resolution=period.resolution,
            duration_days=period.duration_days,
            started_on=period.started_on,
            reminder_time=period.reminder_time,
            status=period.status,
            progress=compute_progress(period.started_on, period.duration_days, read_dates, today),
        )


class JeongseongClosingService:
    """정성 맺기(API-HD-097~099). note 는 본인 응답에만 담고 로그·예외 메시지에 넣지 않는다."""

    def __init__(
        self,
        repo: JeongseongClosingRepository,
        cards: CardService,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        self.repo = repo
        self.cards = cards
        self.today_fn = today_fn

    async def save(
        self, user_id: uuid.UUID, period_id: uuid.UUID, data: JeongseongClosingInput
    ) -> JeongseongClosingSaved:
        """멱등 upsert — 같은 기간을 다시 맺으면 덮어쓴다."""
        try:
            return await self._save_once(user_id, period_id, data)
        except IntegrityError:
            # 같은 기간을 동시에 처음 맺어 유니크에 걸렸다 — 되돌리고 한 번만 다시(이번엔 덮어쓰기).
            await self.repo.rollback()
            return await self._save_once(user_id, period_id, data)

    async def _save_once(
        self, user_id: uuid.UUID, period_id: uuid.UUID, data: JeongseongClosingInput
    ) -> JeongseongClosingSaved:
        today = self.today_fn()
        period = await self.repo.get_period(user_id, period_id, for_update=True)
        if period is None:
            raise NotFoundError(detail="정성 기간을 찾을 수 없어요")
        end_on = period_end(period.started_on, period.duration_days)
        # 마친(completed)·그만둔(abandoned) 기간, 또는 마지막 날이 된 기간만 맺는다.
        if period.status == "active" and today < end_on:
            raise ConflictError(detail="아직 맺을 수 없는 정성 기간이에요")
        closing = await self.repo.get(period.id)
        # 날짜 없이 다시 맺으면 처음 맺은 날을 그대로 둔다.
        closed_on = data.closed_on or (closing.closed_on if closing else today)
        if not period.started_on <= closed_on <= today:
            raise InvalidError(detail="맺은 날이 정성 기간과 맞지 않아요")
        if data.card_id is not None and not await self.repo.has_card(user_id, data.card_id):
            raise InvalidError(detail="받은 말씀 카드만 고를 수 있어요")

        if closing is None:
            closing = JeongseongClosing(
                period_id=period.id,
                user_id=user_id,
                note=data.note,
                card_id=data.card_id,
                way=data.way,
                closed_on=closed_on,
            )
        else:
            closing.note = data.note
            closing.card_id = data.card_id
            closing.way = data.way
            closing.closed_on = closed_on
            closing.updated_at = utcnow()
        self.repo.add(closing)
        saved = JeongseongClosingSaved(**_item(closing, period).model_dump(), card_id=closing.card_id, way=data.way)
        await self.repo.commit()
        return saved

    async def list(self, user_id: uuid.UUID) -> JeongseongClosingListResponse:
        rows = await self.repo.list_for_user(user_id)
        return JeongseongClosingListResponse(items=[_item(closing, period) for closing, period in rows])

    async def detail(self, user_id: uuid.UUID, period_id: uuid.UUID) -> JeongseongClosingDetail:
        period = await self.repo.get_period(user_id, period_id)
        closing = await self.repo.get(period_id) if period is not None else None
        if period is None or closing is None:
            raise NotFoundError(detail="맺은 정성을 찾을 수 없어요")
        item = _item(closing, period)
        # 권리 처리(can_read_full_text)·공개 카드 거르기는 책갈피 모듈의 내 책갈피 목록을 그대로 쓴다.
        mine = (await self.cards.my_cards(user_id, False)).items
        received: list[CardReceiptItem] = sorted(
            (r for r in mine if item.started_on <= r.received_on <= item.ended_on),
            key=lambda r: (r.received_on, str(r.card.id)),
        )
        card = next((r for r in mine if r.card.id == closing.card_id), None)
        return JeongseongClosingDetail(
            **item.model_dump(),
            resolution=period.resolution,
            way="share" if closing.way == "share" else "keep",
            card=card,
            received=received,
        )


def _item(closing: JeongseongClosing, period: JeongseongPeriod) -> JeongseongClosingItem:
    # 이른 맺기(그만두고 맺음)면 맺은 날까지만 — 맺을 때 웹이 고른 후보 범위와 같다.
    ended_on = min(period_end(period.started_on, period.duration_days), closing.closed_on)
    return JeongseongClosingItem(
        period_id=period.id,
        topic=period.topic,
        duration_days=period.duration_days,
        started_on=period.started_on,
        ended_on=ended_on,
        closed_on=closing.closed_on,
        note=closing.note,
    )
