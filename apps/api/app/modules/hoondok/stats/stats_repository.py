"""오늘 운영 요약 집계 쿼리. 모두 개수·상태만 읽는다."""

from datetime import date

from sqlalchemy import func
from sqlalchemy import select as sa_select
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.models import (
    AskUsage,
    ContentRight,
    JeongseongPeriod,
    NotificationPreference,
    PublicQuestion,
    PushSubscription,
    WordCard,
)
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.hoondok.summary_models import SummaryUnit
from app.modules.identity.models import User
from app.modules.pipeline.ingestion_models import IngestionJob, IngestionStatus


class HoondokStatsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session
        self.missions = MissionLogRepository(session)

    async def _count(self, stmt) -> int:
        return int((await self.session.execute(stmt)).scalar_one() or 0)

    # --- 송출 ---------------------------------------------------------------------

    async def ai_daily_between(self, start: date, end: date) -> dict[date, AiDailyContent]:
        """편성표에서 [start, end] 날짜마다 편성된 글."""
        q = (
            sa_select(col(AiDailySchedule.day), AiDailyContent)
            .join(AiDailyContent, col(AiDailyContent.id) == AiDailySchedule.content_id)
            .where(col(AiDailySchedule.day) >= start, col(AiDailySchedule.day) <= end)
        )
        return {day: row for day, row in (await self.session.execute(q)).all()}

    async def right_for(self, volume: str) -> ContentRight | None:
        q = select(ContentRight).where(ContentRight.volume == volume)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def active_cards(self) -> list[WordCard]:
        q = select(WordCard).where(WordCard.status == "active")
        return list((await self.session.execute(q)).scalars().all())

    async def push_sent_on(self, day: date) -> int:
        return await self._count(select(func.count()).where(PushSubscription.last_sent_on == day))

    async def push_failing(self) -> int:
        return await self._count(select(func.count()).where(col(PushSubscription.failed_count) > 0))

    async def push_enabled_users(self) -> int:
        return await self._count(
            select(func.count())
            .select_from(NotificationPreference)
            .join(User, col(User.id) == NotificationPreference.user_id)
            .where(col(NotificationPreference.read_enabled).is_(True), col(User.deleted_at).is_(None))
        )

    # --- 처리 대기 --------------------------------------------------------------------

    async def ai_daily_failed(self) -> int:
        return await self._count(select(func.count()).where(AiDailyContent.status == "failed"))

    async def questions_pending(self) -> int:
        return await self._count(select(func.count()).where(PublicQuestion.status == "pending"))

    async def summaries_in_review(self) -> int:
        return await self._count(
            select(func.count()).where(col(SummaryUnit.review_status).in_(("draft", "review")))
        )

    async def rights_pending(self) -> int:
        return await self._count(select(func.count()).where(ContentRight.status == "pending"))

    async def ingest_failed(self) -> int:
        """적재 현황(IngestionJobService.build_status_response)의 failed_count 와 같은 정의 — 실패 파일명 수."""
        return await self._count(
            select(func.count(func.distinct(IngestionJob.filename))).where(
                IngestionJob.status == IngestionStatus.FAILED
            )
        )

    # --- 오늘 지표 --------------------------------------------------------------------

    async def read_users_on(self, day: date) -> int:
        """그날 훈독을 마친 사람 수. 사용자 화면의 별·연속일과 같은 기준(practice.stars)이다."""
        return await self.missions.count_star_users_on(day)

    async def ask_used_on(self, day: date) -> int:
        return await self._count(
            select(func.coalesce(func.sum(AskUsage.used), 0))
            .select_from(AskUsage)
            .join(User, col(User.id) == AskUsage.user_id)
            .where(AskUsage.day == day, col(User.deleted_at).is_(None))
        )

    async def active_jeongseong_by_duration(self) -> dict[int, int]:
        """진행 중 개인 정성만 — 공식 정성 참여는 공식 정성 목록(API-HD-129)이 센다."""
        q = (
            select(JeongseongPeriod.duration_days, func.count())
            .select_from(JeongseongPeriod)
            .join(User, col(User.id) == JeongseongPeriod.user_id)
            .where(
                JeongseongPeriod.status == "active",
                col(JeongseongPeriod.official_id).is_(None),
                col(User.deleted_at).is_(None),
            )
            .group_by(col(JeongseongPeriod.duration_days))
        )
        return {int(d): int(n) for d, n in (await self.session.execute(q)).all()}
