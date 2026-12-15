"""읽음 표시 (API-HD-118·119).

- 로그인 사용자가 원문 구간을 끝까지 읽은 청크 범위의 원본은 서버다. 본인 것만 읽고 쓴다.
- 보낸 범위는 서버 범위와 합친다(웹 addRange 와 같은 규칙, 권마다 400개). 사용자마다 최근에 고친 40권만 남긴다.
- 권 이름 외의 본문·검색어는 받지 않고, 범위는 로그에 남기지 않는다.
"""

import uuid
from datetime import timedelta

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.modules.hoondok.read_range_models import ReadRangeRow
from app.modules.hoondok.read_ranges.read_ranges_repository import ReadRangeRepository
from app.modules.hoondok.read_ranges.read_ranges_schemas import (
    VOLUME_MAX,
    ReadRanges,
    ReadRangesInput,
    ReadRangesSaved,
    merge_ranges,
)


class ReadRangeService:
    def __init__(self, repo: ReadRangeRepository) -> None:
        self.repo = repo

    async def mine(self, user_id: uuid.UUID, volume: str) -> ReadRanges:
        row = await self.repo.get(user_id, volume)
        return ReadRanges(volume=volume, ranges=row.ranges if row else [])

    async def add(self, user_id: uuid.UUID, data: ReadRangesInput) -> ReadRangesSaved:
        try:
            return await self._add(user_id, data)
        except IntegrityError:
            # 같은 사용자의 동시 저장이 같은 권의 첫 행을 먼저 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._add(user_id, data)

    async def _add(self, user_id: uuid.UUID, data: ReadRangesInput) -> ReadRangesSaved:
        now = utcnow()
        rows: dict[str, ReadRangeRow] = {}
        for index, item in enumerate(data.items):
            row = rows.get(item.volume) or await self.repo.get(user_id, item.volume, for_update=True)
            if row is None:
                row = ReadRangeRow(user_id=user_id, volume=item.volume, ranges=[], created_at=now)
            # 새 리스트로 바꿔 넣는다 — JSON 칸은 제자리 변경을 감지하지 못한다
            row.ranges = merge_ranges([list(r) for r in row.ranges], [list(r) for r in item.ranges])
            if item.volume not in rows:
                # items 앞쪽이 최근 — 40권 정리에서 뒤쪽(오래된) 권이 먼저 빠진다
                row.updated_at = now - timedelta(microseconds=index)
            self.repo.add(row)
            rows[item.volume] = row
        await self.repo.trim(user_id, VOLUME_MAX)
        await self.repo.commit()
        return ReadRangesSaved(items=[ReadRanges(volume=v, ranges=r.ranges) for v, r in rows.items()])
