"""서고 분류 Repository — AsyncSession 은 여기만 보유한다 (ENT-HD-041·042)."""

import uuid

from sqlalchemy import delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.library_category_models import (
    LibraryCategory,
    LibraryCategorySeries,
)


class LibraryCategoryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_categories(
        self, *, visible_only: bool = False
    ) -> list[LibraryCategory]:
        """순서 → 이름순."""
        query = select(LibraryCategory)
        if visible_only:
            query = query.where(col(LibraryCategory.is_visible).is_(True))
        result = await self.session.execute(
            query.order_by(col(LibraryCategory.sort_order), col(LibraryCategory.name))
        )
        return list(result.scalars().all())

    async def list_series(self) -> list[LibraryCategorySeries]:
        """모든 배정 — 분류 안 순서 → 키순."""
        result = await self.session.execute(
            select(LibraryCategorySeries).order_by(
                col(LibraryCategorySeries.sort_order),
                col(LibraryCategorySeries.series_key),
            )
        )
        return list(result.scalars().all())

    async def series_of(self, category_id: uuid.UUID) -> list[str]:
        result = await self.session.execute(
            select(col(LibraryCategorySeries.series_key))
            .where(col(LibraryCategorySeries.category_id) == category_id)
            .order_by(
                col(LibraryCategorySeries.sort_order),
                col(LibraryCategorySeries.series_key),
            )
        )
        return list(result.scalars().all())

    async def get(self, category_id: uuid.UUID) -> LibraryCategory | None:
        return await self.session.get(LibraryCategory, category_id)

    async def get_by_name(self, name: str) -> LibraryCategory | None:
        result = await self.session.execute(
            select(LibraryCategory).where(LibraryCategory.name == name)
        )
        return result.scalar_one_or_none()

    async def max_sort_order(self) -> int:
        result = await self.session.execute(
            select(func.max(LibraryCategory.sort_order))
        )
        value = result.scalar_one_or_none()
        return int(value) if value is not None else -1

    async def save(
        self, category: LibraryCategory, series_keys: list[str] | None = None
    ) -> None:
        """분류를 저장하고, `series_keys` 를 주면 배정을 그 목록으로 바꾼다.

        다른 분류에 있던 시리즈는 이 분류로 옮긴다(시리즈는 분류 하나에만 속한다).
        flush 만 한다 — 감사 기록(log_audit)이 함께 커밋한다. 실패는 롤백 뒤 그대로 올린다.
        """
        self.session.add(category)
        try:
            await self.session.flush()
            if series_keys is not None:
                await self.session.execute(
                    delete(LibraryCategorySeries).where(
                        (col(LibraryCategorySeries.category_id) == category.id)
                        | col(LibraryCategorySeries.series_key).in_(series_keys)
                    )
                )
                for index, key in enumerate(series_keys):
                    self.session.add(
                        LibraryCategorySeries(
                            series_key=key, category_id=category.id, sort_order=index
                        )
                    )
                await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(category)

    async def delete(self, category: LibraryCategory) -> None:
        """분류와 그 배정을 지운다 — 시리즈는 분류 없음으로 돌아간다. 커밋하지 않는다(감사 기록과 함께 커밋).

        PostgreSQL 은 FK `ON DELETE CASCADE` 가 지우지만 SQLite 테스트는 FK 를 끄고 돌아서 직접 지운다.
        """
        await self.session.execute(
            delete(LibraryCategorySeries).where(
                col(LibraryCategorySeries.category_id) == category.id
            )
        )
        await self.session.delete(category)
        await self.session.flush()
