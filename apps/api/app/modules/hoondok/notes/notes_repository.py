"""한 줄 기록 저장소 (ENT-HD-033)."""

import uuid
from datetime import date

from sqlalchemy import delete, select
from sqlmodel import col

from app.modules.hoondok.note_models import HoondokNote


class NoteRepository:
    def __init__(self, session) -> None:
        self.session = session

    async def get(self, note_id: uuid.UUID) -> HoondokNote | None:
        return await self.session.get(HoondokNote, note_id)

    async def daily_on(self, user_id: uuid.UUID, note_date: date) -> HoondokNote | None:
        q = select(HoondokNote).where(
            col(HoondokNote.user_id) == user_id,
            col(HoondokNote.kind) == "daily",
            col(HoondokNote.note_date) == note_date,
        )
        return (await self.session.execute(q)).scalars().first()

    async def meditate_of(self, user_id: uuid.UUID, summary_id: uuid.UUID, question_index: int) -> HoondokNote | None:
        q = select(HoondokNote).where(
            col(HoondokNote.user_id) == user_id,
            col(HoondokNote.kind) == "meditate",
            col(HoondokNote.summary_id) == summary_id,
            col(HoondokNote.question_index) == question_index,
        )
        return (await self.session.execute(q)).scalars().first()

    @staticmethod
    def _scope(q, volume: str | None, summary_id: uuid.UUID | None):
        """묵상 답 목록을 권·요약으로 좁힌다. daily·pray 는 둘 다 None 이다."""
        if volume is not None:
            q = q.where(col(HoondokNote.volume) == volume)
        if summary_id is not None:
            q = q.where(col(HoondokNote.summary_id) == summary_id)
        return q

    async def days(
        self,
        user_id: uuid.UUID,
        kind: str,
        before: date | None,
        limit: int,
        volume: str | None = None,
        summary_id: uuid.UUID | None = None,
    ) -> list[date]:
        """한 줄이 있는 날짜, 최근 순. before 는 그 날짜 미만."""
        q = select(col(HoondokNote.note_date)).where(col(HoondokNote.user_id) == user_id, col(HoondokNote.kind) == kind)
        q = self._scope(q, volume, summary_id)
        if before is not None:
            q = q.where(col(HoondokNote.note_date) < before)
        q = q.distinct().order_by(col(HoondokNote.note_date).desc()).limit(limit)
        return list((await self.session.execute(q)).scalars().all())

    async def on_days(
        self,
        user_id: uuid.UUID,
        kind: str,
        days: list[date],
        volume: str | None = None,
        summary_id: uuid.UUID | None = None,
    ) -> list[HoondokNote]:
        q = select(HoondokNote).where(
            col(HoondokNote.user_id) == user_id,
            col(HoondokNote.kind) == kind,
            col(HoondokNote.note_date).in_(days),
        )
        q = self._scope(q, volume, summary_id).order_by(
            col(HoondokNote.note_date).desc(),
            col(HoondokNote.created_at).desc(),
            col(HoondokNote.id),
        )
        return list((await self.session.execute(q)).scalars().all())

    def add(self, row: HoondokNote) -> None:
        self.session.add(row)

    async def remove(self, row: HoondokNote) -> None:
        await self.session.delete(row)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(delete(HoondokNote).where(col(HoondokNote.user_id) == user_id))
