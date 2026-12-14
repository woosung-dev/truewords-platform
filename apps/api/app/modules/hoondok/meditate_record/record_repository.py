"""네 단계 훈독 기록 Repository — AsyncSession 은 여기만 보유한다."""

import uuid
from datetime import date

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import CardCollectionItem, ContentRight, VolumeSection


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

    async def get_own(self, user_id: uuid.UUID, record_id: uuid.UUID) -> MeditationRecordRow | None:
        """본인 기록만(남의 것이면 None)."""
        q = select(MeditationRecordRow).where(MeditationRecordRow.id == record_id, MeditationRecordRow.user_id == user_id)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def kept_cards(self, user_id: uuid.UUID, open_date: date | None = None) -> list[MeditationRecordRow]:
        """카드를 남긴 기록, 남긴 시각 최근 순(같으면 id — 결과를 고정한다). open_date 를 주면 그날 것만."""
        q = (
            select(MeditationRecordRow)
            .where(MeditationRecordRow.user_id == user_id, col(MeditationRecordRow.card_sentence).is_not(None))
            .order_by(col(MeditationRecordRow.card_kept_at).desc(), col(MeditationRecordRow.id).desc())
        )
        if open_date is not None:
            q = q.where(MeditationRecordRow.open_date == open_date)
        return list((await self.session.execute(q)).scalars().all())

    async def collection_ids_by_record(self, user_id: uuid.UUID) -> dict[uuid.UUID, list[uuid.UUID]]:
        """남긴 훈독 카드마다 담긴 나만의 모음 id(ENT-HD-032), 담은 순."""
        q = (
            select(CardCollectionItem.meditation_record_id, CardCollectionItem.collection_id)
            .where(
                CardCollectionItem.user_id == user_id, col(CardCollectionItem.meditation_record_id).is_not(None)
            )
            .order_by(col(CardCollectionItem.created_at), col(CardCollectionItem.id))
        )
        by_record: dict[uuid.UUID, list[uuid.UUID]] = {}
        for record_id, collection_id in (await self.session.execute(q)).all():
            if record_id is not None:
                by_record.setdefault(record_id, []).append(collection_id)
        return by_record

    async def remove_from_collections(self, user_id: uuid.UUID, record_id: uuid.UUID) -> None:
        """남기지 않기 — 이 카드가 담긴 모음 항목을 모두 뺀다. 커밋하지 않는다(칼럼 비우기와 한 번에 커밋)."""
        await self.session.execute(
            delete(CardCollectionItem).where(
                col(CardCollectionItem.user_id) == user_id, col(CardCollectionItem.meditation_record_id) == record_id
            )
        )

    async def finished_days(self, user_id: uuid.UUID, before: date | None, limit: int) -> list[date]:
        """마친 기록(finished_at 있음)이 있는 날짜, 최근 순. before 는 그 날짜 미만."""
        q = select(col(MeditationRecordRow.open_date)).where(
            MeditationRecordRow.user_id == user_id, col(MeditationRecordRow.finished_at).is_not(None)
        )
        if before is not None:
            q = q.where(MeditationRecordRow.open_date < before)
        q = q.distinct().order_by(col(MeditationRecordRow.open_date).desc()).limit(limit)
        return list((await self.session.execute(q)).scalars().all())

    async def finished_on(self, user_id: uuid.UUID, days: list[date]) -> list[MeditationRecordRow]:
        q = select(MeditationRecordRow).where(
            MeditationRecordRow.user_id == user_id,
            col(MeditationRecordRow.open_date).in_(days),
            col(MeditationRecordRow.finished_at).is_not(None),
        )
        return list((await self.session.execute(q)).scalars().all())

    async def contents(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, AiDailyContent]:
        if not ids:
            return {}
        q = select(AiDailyContent).where(col(AiDailyContent.id).in_(ids))
        return {row.id: row for row in (await self.session.execute(q)).scalars().all()}

    async def right_for(self, volume: str) -> ContentRight | None:
        q = select(ContentRight).where(ContentRight.volume == volume)
        return (await self.session.execute(q)).scalars().first()

    async def sections(self, volume: str) -> list[VolumeSection]:
        q = select(VolumeSection).where(VolumeSection.volume == volume).order_by(col(VolumeSection.position))
        return list((await self.session.execute(q)).scalars().all())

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
