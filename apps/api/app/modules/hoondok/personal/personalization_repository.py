"""책갈피 개인화 Repository — AsyncSession 은 여기만 보유한다 (ENT-HD-028)."""

import uuid

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession

from app.modules.hoondok.personalization_models import HoondokPersonalization


class PersonalizationRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, user_id: uuid.UUID) -> HoondokPersonalization | None:
        return await self.session.get(HoondokPersonalization, user_id)

    async def save(self, row: HoondokPersonalization) -> HoondokPersonalization:
        self.session.add(row)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(row)
        return row

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. MissionLogRepository.delete_for_user 와 같은 규약."""
        await self.session.execute(
            delete(HoondokPersonalization).where(HoondokPersonalization.user_id == user_id)  # pyright: ignore[reportArgumentType]
        )
