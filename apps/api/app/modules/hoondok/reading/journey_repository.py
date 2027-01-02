"""권리와 정성 원문 저장소. DB 접근과 동시 생성 제약을 한곳에 둔다."""

import uuid
from datetime import date, timedelta

from sqlalchemy import delete
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import utcnow
from app.modules.hoondok.models import (
    ClientErrorEvent,
    ContentRight,
    JeongseongPeriod,
    JeongseongReading,
)
from app.modules.identity.models import User

# 앱 오류 기록 보관 기간. 개인정보 처리방침(/privacy)의 "오류 기록 최대 90일"과 같은 값이다
ERROR_RETENTION_DAYS = 90


class JourneyRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_rights(self) -> list[ContentRight]:
        result = await self.session.execute(
            select(ContentRight).order_by(ContentRight.volume).execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def right_for(self, volume: str) -> ContentRight | None:
        """한 권의 권리. 기다리는 동안 철회된 권리를 보도록 세션에 남은 행도 다시 읽는다."""
        result = await self.session.execute(
            select(ContentRight).where(col(ContentRight.volume) == volume).execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_right(self, right_id: uuid.UUID) -> ContentRight | None:
        return await self.session.get(ContentRight, right_id)

    async def save_right(self, right: ContentRight, *, commit: bool = True) -> ContentRight:
        self.session.add(right)
        try:
            if commit:
                await self.session.commit()
            else:
                await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(right)
        return right

    async def list_readings(self, period_id: uuid.UUID) -> list[JeongseongReading]:
        result = await self.session.execute(select(JeongseongReading).where(JeongseongReading.period_id == period_id))
        return list(result.scalars().all())

    async def get_reading(self, period_id: uuid.UUID, reading_date: date) -> JeongseongReading | None:
        result = await self.session.execute(
            select(JeongseongReading).where(
                JeongseongReading.period_id == period_id,
                JeongseongReading.reading_date == reading_date,
            )
        )
        return result.scalar_one_or_none()

    async def lock_active_period(self, period_id: uuid.UUID) -> bool:
        """검색 후 저장 직전 획득. 잠금은 같은 세션의 저장 커밋까지 유지한다."""
        result = await self.session.execute(
            select(JeongseongPeriod)
            .where(JeongseongPeriod.id == period_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        period = result.scalar_one_or_none()
        return period is not None and period.status == "active"

    async def release(self) -> None:
        await self.session.rollback()

    async def save_reading(self, reading: JeongseongReading) -> JeongseongReading | None:
        period_id, reading_date = reading.period_id, reading.reading_date
        # 삭제·중단과 경쟁할 때 부모 행을 잠그고 다시 판정한다.
        if not await self.lock_active_period(period_id):
            await self.session.rollback()
            return None
        self.session.add(reading)
        try:
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()
            winner = await self.get_reading(period_id, reading_date)
            if winner is None:
                raise
            return winner
        await self.session.refresh(reading)
        return reading

    async def save_error(self, event: ClientErrorEvent) -> None:
        if event.user_id is not None:
            result = await self.session.execute(
                select(User).where(User.id == event.user_id).with_for_update().execution_options(populate_existing=True)
            )
            user = result.scalar_one_or_none()
            if user is None or user.deleted_at is not None:
                await self.session.rollback()
                return
        self.session.add(event)
        # 처리방침에 적은 보관 기간. 새 오류를 넣을 때 지난 행을 함께 지운다
        await self.session.execute(
            delete(ClientErrorEvent)
            .where(col(ClientErrorEvent.occurred_at) < utcnow() - timedelta(days=ERROR_RETENTION_DAYS))
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()
