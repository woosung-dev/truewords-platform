"""화면 설정 저장소 (ENT-HD-035)."""

import uuid

from sqlalchemy import delete, select
from sqlmodel import col

from app.modules.hoondok.user_prefs_models import CardPhotoRow, UserPrefsRow


class UserPrefsRepository:
    def __init__(self, session) -> None:
        self.session = session

    async def get(
        self, user_id: uuid.UUID, *, for_update: bool = False
    ) -> UserPrefsRow | None:
        q = select(UserPrefsRow).where(col(UserPrefsRow.user_id) == user_id)
        if for_update:
            # 같은 사용자의 동시 저장(두 탭·기기 값 올리기)을 줄 세운다. SQLite 는 무시한다
            q = q.with_for_update()
        return (await self.session.execute(q)).scalars().first()

    def add(self, row: UserPrefsRow) -> None:
        """커밋하지 않는다 — 서비스가 commit() 한다."""
        self.session.add(row)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(
            delete(UserPrefsRow).where(col(UserPrefsRow.user_id) == user_id)
        )
        await self.session.execute(
            delete(CardPhotoRow).where(col(CardPhotoRow.user_id) == user_id)
        )

    async def photos(self, user_id: uuid.UUID) -> list[CardPhotoRow]:
        query = (
            select(CardPhotoRow)
            .where(col(CardPhotoRow.user_id) == user_id)
            .order_by(col(CardPhotoRow.slot))
        )
        return list((await self.session.execute(query)).scalars().all())

    def add_photo(self, row: CardPhotoRow) -> None:
        self.session.add(row)

    async def delete_photo(self, user_id: uuid.UUID, photo_id: uuid.UUID) -> None:
        await self.session.execute(
            delete(CardPhotoRow).where(
                col(CardPhotoRow.user_id) == user_id, col(CardPhotoRow.id) == photo_id
            )
        )
