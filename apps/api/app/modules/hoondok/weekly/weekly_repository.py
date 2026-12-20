"""이번 주 책갈피 Repository — AsyncSession 은 여기만 보유한다 (ENT-HD-039)."""

import uuid
from datetime import date

from sqlalchemy import ColumnElement, delete, or_
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.ai_daily_models import AiDailySchedule
from app.modules.hoondok.models import JeongseongPeriod, WordCard
from app.modules.hoondok.weekly_bookmark_models import WeeklyBookmarkRow


def _pinned_where(user_id: uuid.UUID, auto_until: date) -> tuple[ColumnElement[bool], ...]:
    """꽂아 둔 주(눌렀거나 week_start 가 auto_until 이하) 중 지금 공개된 카드. WordCard 조인이 필요하다."""
    return (
        col(WeeklyBookmarkRow.user_id) == user_id,
        or_(col(WeeklyBookmarkRow.pinned_at).is_not(None), col(WeeklyBookmarkRow.week_start) <= auto_until),
        col(WordCard.status) == "active",
    )


class WeeklyBookmarkRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def weeks(self, user_id: uuid.UUID, starts: list[date]) -> dict[date, WeeklyBookmarkRow]:
        q = select(WeeklyBookmarkRow).where(
            WeeklyBookmarkRow.user_id == user_id, col(WeeklyBookmarkRow.week_start).in_(starts)
        )
        return {row.week_start: row for row in (await self.session.execute(q)).scalars().all()}

    async def schedule_topics(self, days: list[date]) -> dict[date, str]:
        """날짜별 편성 주제(QD) — 주제가 있는 날만."""
        q = select(col(AiDailySchedule.day), col(AiDailySchedule.topic)).where(
            col(AiDailySchedule.day).in_(days), col(AiDailySchedule.topic).is_not(None)
        )
        return {day: topic for day, topic in (await self.session.execute(q)).all() if topic}

    async def periods_started_by(self, user_id: uuid.UUID, day: date) -> list[JeongseongPeriod]:
        """day 까지 시작한 정성 기간 전부(상태 무관) — 그날 진행 중이었는지는 서비스가 날짜로 가린다."""
        q = select(JeongseongPeriod).where(
            JeongseongPeriod.user_id == user_id, col(JeongseongPeriod.started_on) <= day
        )
        return list((await self.session.execute(q)).scalars().all())

    async def has_pinned(self, user_id: uuid.UUID, auto_until: date) -> bool:
        """정원 "지난 주들"(pinned_page)에 보일 주가 하나라도 있는가 — 같은 조건, 지금 공개된 카드만."""
        q = (
            select(WeeklyBookmarkRow.id)
            .join(WordCard, col(WordCard.id) == col(WeeklyBookmarkRow.card_id))
            .where(*_pinned_where(user_id, auto_until))
            .limit(1)
        )
        return (await self.session.execute(q)).first() is not None

    async def pinned_page(
        self, user_id: uuid.UUID, before: date, auto_until: date, limit: int
    ) -> list[WeeklyBookmarkRow]:
        """before 미만 주 중 꽂아 둔 주, 지금 공개된 카드만, 최근 주부터."""
        q = (
            select(WeeklyBookmarkRow)
            .join(WordCard, col(WordCard.id) == col(WeeklyBookmarkRow.card_id))
            .where(col(WeeklyBookmarkRow.week_start) < before, *_pinned_where(user_id, auto_until))
            .order_by(col(WeeklyBookmarkRow.week_start).desc())
            .limit(limit)
        )
        return list((await self.session.execute(q)).scalars().all())

    async def save(self, row: WeeklyBookmarkRow) -> WeeklyBookmarkRow:
        """커밋 실패(IntegrityError 포함)는 롤백 뒤 그대로 올린다 — 서비스가 다시 읽는다."""
        self.session.add(row)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(row)
        return row

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """UserDataPurger 규약 — 커밋하지 않는다. 사용자 저장 커밋에 함께 묶인다."""
        await self.session.execute(delete(WeeklyBookmarkRow).where(col(WeeklyBookmarkRow.user_id) == user_id))
