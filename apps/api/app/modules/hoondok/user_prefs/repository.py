"""화면 설정 Repository — AsyncSession 은 여기만 보유한다."""

import uuid

from sqlalchemy import delete
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.user_prefs_models import UserPrefsRow


class UserPrefsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get(self, user_id: uuid.UUID, *, for_update: bool = False) -> UserPrefsRow | None:
        q = select(UserPrefsRow).where(UserPrefsRow.user_id == user_id)
        if for_update:
            # 두 탭의 동시 저장을 줄 세운다. SQLite 는 무시한다
            q = q.with_for_update()
        return (await self.session.execute(q)).scalar_one_or_none()

    def add(self, row: UserPrefsRow) -> None:
        self.session.add(row)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(delete(UserPrefsRow).where(col(UserPrefsRow.user_id) == user_id))
