"""훈독 배경음 Repository. 쓰기는 flush 만 한다 — 감사 기록(log_audit)이 함께 커밋한다."""

import uuid

from sqlalchemy import func
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.bgm_models import BgmTrack


class BgmRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def release(self) -> None:
        """읽기를 끝내 커넥션을 돌려준다 — 파일을 다 보낼 때까지 쥐면 느린 수신자 십여 명이 풀을 비운다."""
        await self.session.commit()

    async def list(self, *, active_only: bool) -> list[BgmTrack]:
        q = select(BgmTrack).order_by(col(BgmTrack.position), col(BgmTrack.created_at))
        if active_only:
            q = q.where(col(BgmTrack.is_active).is_(True))
        return list((await self.session.execute(q)).scalars().all())

    async def get(self, track_id: uuid.UUID) -> BgmTrack | None:
        return await self.session.get(BgmTrack, track_id)

    async def next_position(self) -> int:
        q = select(func.max(BgmTrack.position))
        top = (await self.session.execute(q)).scalar_one_or_none()
        return 0 if top is None else int(top) + 1

    async def save(self, row: BgmTrack) -> None:
        self.session.add(row)
        try:
            await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise

    async def delete(self, row: BgmTrack) -> None:
        await self.session.delete(row)
        await self.session.flush()

    async def rollback(self) -> None:
        await self.session.rollback()
