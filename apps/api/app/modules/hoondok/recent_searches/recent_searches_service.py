"""최근 검색 (API-HD-122~125).

- 로그인 사용자의 "최근 검색" 화면에만 쓴다. 통계·추천·분석에 쓰지 않는다. 본인 것만 읽고 쓴다.
- 검색어는 로그·오류 수집에 싣지 않는다. unique 충돌 예외(IntegrityError)는 바인딩 값(검색어)을 담으므로 기록하지 않고 다시 시도만 한다.
- 같은 말은 한 줄로 두고 다시 검색하면 맨 앞으로 옮긴다. 사용자마다 최근 10개만 남긴다.
"""

import uuid
from datetime import timedelta

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.modules.hoondok.recent_search_models import RecentSearchRow
from app.modules.hoondok.recent_searches.recent_searches_repository import RecentSearchRepository
from app.modules.hoondok.recent_searches.recent_searches_schemas import (
    RECENT_MAX,
    RecentSearch,
    RecentSearches,
    RecentSearchesInput,
)


class RecentSearchNotFound(Exception):
    """없거나 남의 것 — 라우터가 404 로 바꾼다."""


class RecentSearchService:
    def __init__(self, repo: RecentSearchRepository) -> None:
        self.repo = repo

    async def mine(self, user_id: uuid.UUID) -> RecentSearches:
        rows = await self.repo.list_for_user(user_id)
        return RecentSearches(items=[RecentSearch(id=r.id, query=r.query, searched_at=r.searched_at) for r in rows])

    async def add(self, user_id: uuid.UUID, data: RecentSearchesInput) -> RecentSearches:
        try:
            await self._add(user_id, data)
        except IntegrityError:
            # 같은 사용자의 동시 저장이 같은 말의 행을 먼저 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 고친다)
            await self.repo.rollback()
            await self._add(user_id, data)
        return await self.mine(user_id)

    async def _add(self, user_id: uuid.UUID, data: RecentSearchesInput) -> None:
        now = utcnow()
        for index, query in enumerate(dict.fromkeys(data.queries)):
            row = await self.repo.get_by_query(user_id, query)
            if row is None:
                row = RecentSearchRow(user_id=user_id, query=query)
            # queries 앞쪽이 최근 — 같은 시각이 되지 않게 1µs 씩 뒤로 둔다
            row.searched_at = now - timedelta(microseconds=index)
            self.repo.add(row)
        await self.repo.trim(user_id, RECENT_MAX)
        await self.repo.commit()

    async def delete_one(self, user_id: uuid.UUID, search_id: uuid.UUID) -> None:
        if not await self.repo.delete_one(user_id, search_id):
            raise RecentSearchNotFound
        await self.repo.commit()

    async def clear(self, user_id: uuid.UUID) -> None:
        await self.repo.delete_for_user(user_id)
        await self.repo.commit()
