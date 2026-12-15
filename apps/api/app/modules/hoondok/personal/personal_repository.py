"""맞춤 첫 말씀 답 저장소 (ENT-HD-037)."""

import uuid

from sqlalchemy import delete, select
from sqlmodel import col

from app.modules.hoondok.personal_models import UserPersonalRow


class UserPersonalRepository:
    def __init__(self, session) -> None:
        self.session = session

    async def get(self, user_id: uuid.UUID, *, for_update: bool = False) -> UserPersonalRow | None:
        q = select(UserPersonalRow).where(col(UserPersonalRow.user_id) == user_id)
        if for_update:
            # 같은 사용자의 동시 저장(두 탭·기기 값 올리기)을 줄 세운다. SQLite 는 무시한다
            q = q.with_for_update()
        return (await self.session.execute(q)).scalars().first()

    def add(self, row: UserPersonalRow) -> None:
        """커밋하지 않는다 — 서비스가 commit() 한다."""
        self.session.add(row)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """답 지우기(API-HD-128)·계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다."""
        await self.session.execute(delete(UserPersonalRow).where(col(UserPersonalRow.user_id) == user_id))
