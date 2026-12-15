"""최근 검색 저장소 (ENT-HD-036)."""

import uuid

from sqlalchemy import delete, select
from sqlmodel import col

from app.modules.hoondok.recent_search_models import RecentSearchRow


class RecentSearchRepository:
    def __init__(self, session) -> None:
        self.session = session

    async def list_for_user(self, user_id: uuid.UUID) -> list[RecentSearchRow]:
        q = (
            select(RecentSearchRow)
            .where(col(RecentSearchRow.user_id) == user_id)
            .order_by(col(RecentSearchRow.searched_at).desc(), col(RecentSearchRow.id))
        )
        return list((await self.session.execute(q)).scalars().all())

    async def get_by_query(self, user_id: uuid.UUID, query: str) -> RecentSearchRow | None:
        q = (
            select(RecentSearchRow)
            .where(col(RecentSearchRow.user_id) == user_id, col(RecentSearchRow.query) == query)
            .with_for_update()
        )
        return (await self.session.execute(q)).scalars().first()

    def add(self, row: RecentSearchRow) -> None:
        """커밋하지 않는다 — 서비스가 한 번에 commit() 한다."""
        self.session.add(row)

    async def trim(self, user_id: uuid.UUID, keep: int) -> None:
        """최근 keep 개만 남긴다. 커밋하지 않는다."""
        await self.session.flush()
        q = (
            select(col(RecentSearchRow.id))
            .where(col(RecentSearchRow.user_id) == user_id)
            .order_by(col(RecentSearchRow.searched_at).desc(), col(RecentSearchRow.id))
            .offset(keep)
        )
        stale = list((await self.session.execute(q)).scalars().all())
        if stale:
            await self.session.execute(delete(RecentSearchRow).where(col(RecentSearchRow.id).in_(stale)))

    async def delete_one(self, user_id: uuid.UUID, search_id: uuid.UUID) -> bool:
        """본인 것만 지운다. 지웠으면 True. 커밋하지 않는다."""
        result = await self.session.execute(
            delete(RecentSearchRow).where(col(RecentSearchRow.id) == search_id, col(RecentSearchRow.user_id) == user_id)
        )
        return bool(getattr(result, "rowcount", 0))

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """모두 지우기(API-HD-125)와 계정 삭제(API-HD-011)에 쓴다 — 커밋하지 않는다."""
        await self.session.execute(delete(RecentSearchRow).where(col(RecentSearchRow.user_id) == user_id))
