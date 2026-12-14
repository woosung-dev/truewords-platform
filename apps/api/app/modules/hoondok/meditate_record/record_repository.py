"""네 단계 훈독 기록 Repository — AsyncSession 은 여기만 보유한다."""

import uuid
from datetime import date

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.ai_daily_models import AiDailySchedule
from app.modules.hoondok.meditate_record_models import MeditationRecordRow


class MeditationRecordRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def scheduled_content(self, day: date) -> uuid.UUID | None:
        """그날 편성된 AI 훈독 글(훈독 나눔과 같은 판정)."""
        q = select(AiDailySchedule.content_id).where(AiDailySchedule.day == day)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def get_mine(
        self, user_id: uuid.UUID, day: date, content_id: uuid.UUID, *, for_update: bool = False
    ) -> MeditationRecordRow | None:
        q = select(MeditationRecordRow).where(
            MeditationRecordRow.user_id == user_id,
            MeditationRecordRow.open_date == day,
            MeditationRecordRow.content_id == content_id,
        )
        if for_update:
            # 같은 사용자의 동시 저장(손님 진행 올리기와 본인 저장)을 줄 세운다. SQLite 는 무시한다
            q = q.with_for_update()
        return (await self.session.execute(q)).scalar_one_or_none()

    def add(self, row: MeditationRecordRow) -> None:
        """커밋하지 않는다 — 서비스가 마침 기록과 함께 commit() 한다."""
        self.session.add(row)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(delete(MeditationRecordRow).where(col(MeditationRecordRow.user_id) == user_id))
