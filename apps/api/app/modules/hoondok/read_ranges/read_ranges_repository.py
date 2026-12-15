"""읽음 표시 저장소 (ENT-HD-034)."""

import uuid

from sqlalchemy import delete, select
from sqlmodel import col

from app.modules.hoondok.read_range_models import ReadRangeRow


class ReadRangeRepository:
    def __init__(self, session) -> None:
        self.session = session

    async def get(self, user_id: uuid.UUID, volume: str, *, for_update: bool = False) -> ReadRangeRow | None:
        q = select(ReadRangeRow).where(col(ReadRangeRow.user_id) == user_id, col(ReadRangeRow.volume) == volume)
        if for_update:
            # 같은 사용자의 동시 저장(두 탭·기기 값 올리기)을 줄 세운다. SQLite 는 무시한다
            q = q.with_for_update()
        return (await self.session.execute(q)).scalars().first()

    def add(self, row: ReadRangeRow) -> None:
        """커밋하지 않는다 — 서비스가 한 번에 commit() 한다."""
        self.session.add(row)

    async def trim(self, user_id: uuid.UUID, keep: int) -> None:
        """최근에 고친 권 keep 개만 남긴다. 커밋하지 않는다."""
        await self.session.flush()
        q = (
            select(col(ReadRangeRow.id))
            .where(col(ReadRangeRow.user_id) == user_id)
            .order_by(col(ReadRangeRow.updated_at).desc())
            .offset(keep)
        )
        stale = list((await self.session.execute(q)).scalars().all())
        if stale:
            await self.session.execute(delete(ReadRangeRow).where(col(ReadRangeRow.id).in_(stale)))

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(delete(ReadRangeRow).where(col(ReadRangeRow.user_id) == user_id))
