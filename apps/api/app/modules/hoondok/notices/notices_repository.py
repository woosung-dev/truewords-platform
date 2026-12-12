"""훈독 공지 Repository — AsyncSession 은 여기만 보유한다 (ENT-HD-023·024)."""

import uuid
from datetime import datetime

from sqlalchemy import ColumnElement, and_, case, func, or_, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.notice_models import Notice, NoticeCategory

PUBLISHED = "published"


class NoticeRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # --- 분류 ---------------------------------------------------------------

    async def list_categories(self) -> list[NoticeCategory]:
        result = await self.session.execute(
            select(NoticeCategory).order_by(col(NoticeCategory.position), col(NoticeCategory.name))
        )
        return list(result.scalars().all())

    async def categories_by_id(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, NoticeCategory]:
        if not ids:
            return {}
        result = await self.session.execute(
            select(NoticeCategory).where(col(NoticeCategory.id).in_(ids))
        )
        return {c.id: c for c in result.scalars().all()}

    async def get_category(self, category_id: uuid.UUID) -> NoticeCategory | None:
        return await self.session.get(NoticeCategory, category_id)

    async def get_category_by_name(self, name: str) -> NoticeCategory | None:
        result = await self.session.execute(select(NoticeCategory).where(NoticeCategory.name == name))
        return result.scalar_one_or_none()

    async def max_category_position(self) -> int:
        result = await self.session.execute(select(func.max(NoticeCategory.position)))
        value = result.scalar_one_or_none()
        return int(value) if value is not None else -1

    async def category_counts(self) -> dict[uuid.UUID, tuple[int, int]]:
        """분류별 (전체 글 수, 게시 글 수)."""
        published = func.sum(case((col(Notice.status) == PUBLISHED, 1), else_=0))
        result = await self.session.execute(
            select(col(Notice.category_id), func.count(), published)
            .where(col(Notice.category_id).is_not(None))
            .group_by(col(Notice.category_id))
        )
        return {row[0]: (int(row[1]), int(row[2] or 0)) for row in result.all()}

    async def published_categories(self) -> list[NoticeCategory]:
        """게시된 글이 하나라도 있는 분류. 사용자 화면의 탭 목록이다."""
        has_published = (
            select(Notice.id)
            .where(Notice.category_id == NoticeCategory.id, Notice.status == PUBLISHED)
            .exists()
        )
        result = await self.session.execute(
            select(NoticeCategory).where(has_published).order_by(col(NoticeCategory.position), col(NoticeCategory.name))
        )
        return list(result.scalars().all())

    async def delete_category(self, category: NoticeCategory) -> None:
        """분류를 지우고 그 분류의 글은 '분류 없음'으로 남긴다. 커밋하지 않는다(감사 기록과 함께 커밋)."""
        await self.session.execute(
            update(Notice).where(col(Notice.category_id) == category.id).values(category_id=None)
        )
        await self.session.delete(category)
        await self.session.flush()

    # --- 글 ---------------------------------------------------------------

    async def get(self, notice_id: uuid.UUID) -> Notice | None:
        return await self.session.get(Notice, notice_id)

    async def page_published(
        self, category_id: uuid.UUID | None, offset: int, limit: int
    ) -> tuple[list[Notice], int]:
        """공개 목록 — 고정 글 먼저, 그다음 게시 최신순."""
        where: list[ColumnElement[bool]] = [col(Notice.status) == PUBLISHED]
        if category_id is not None:
            where.append(col(Notice.category_id) == category_id)
        total = int((await self.session.execute(select(func.count()).select_from(Notice).where(*where))).scalar_one())
        result = await self.session.execute(
            select(Notice)
            .where(*where)
            .order_by(col(Notice.pinned).desc(), col(Notice.published_at).desc(), col(Notice.id))
            .offset(offset)
            .limit(limit)
        )
        return list(result.scalars().all()), total

    async def neighbors(self, notice: Notice) -> tuple[Notice | None, Notice | None]:
        """(이전글, 다음글) — 게시 시각 순서. 같은 시각이면 id 로 가른다. 고정 여부·분류는 보지 않는다."""
        at: datetime | None = notice.published_at
        if at is None:
            return None, None
        older = await self.session.execute(
            select(Notice)
            .where(
                Notice.status == PUBLISHED,
                or_(col(Notice.published_at) < at, and_(col(Notice.published_at) == at, col(Notice.id) < notice.id)),
            )
            .order_by(col(Notice.published_at).desc(), col(Notice.id).desc())
            .limit(1)
        )
        newer = await self.session.execute(
            select(Notice)
            .where(
                Notice.status == PUBLISHED,
                or_(col(Notice.published_at) > at, and_(col(Notice.published_at) == at, col(Notice.id) > notice.id)),
            )
            .order_by(col(Notice.published_at).asc(), col(Notice.id).asc())
            .limit(1)
        )
        return older.scalars().first(), newer.scalars().first()

    async def page_admin(
        self, status: str | None, category_id: uuid.UUID | None, offset: int, limit: int
    ) -> tuple[list[Notice], int]:
        """admin 목록 — 고친 순서(최근 수정 먼저)."""
        where: list[ColumnElement[bool]] = []
        if status is not None:
            where.append(col(Notice.status) == status)
        if category_id is not None:
            where.append(col(Notice.category_id) == category_id)
        total = int((await self.session.execute(select(func.count()).select_from(Notice).where(*where))).scalar_one())
        result = await self.session.execute(
            select(Notice).where(*where).order_by(col(Notice.updated_at).desc(), col(Notice.id)).offset(offset).limit(limit)
        )
        return list(result.scalars().all()), total

    # --- 저장 ---------------------------------------------------------------

    async def save(self, row: Notice | NoticeCategory) -> None:
        """flush 만 한다 — 감사 기록(log_audit)이 함께 커밋한다. 실패는 롤백 뒤 그대로 올린다."""
        self.session.add(row)
        try:
            await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(row)

    async def delete_notice(self, notice: Notice) -> None:
        await self.session.delete(notice)
        await self.session.flush()
