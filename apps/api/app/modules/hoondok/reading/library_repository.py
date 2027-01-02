"""말씀 서고 Repository — AsyncSession 은 여기만 보유한다 (ENT-HD-010~012·021, PLAN-HD-007)."""

import uuid
from collections.abc import Sequence

from sqlalchemy import case, delete, func, update
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import utcnow
from app.modules.hoondok.models import (
    ContentRight,
    PassageHighlight,
    PassageMark,
    ReadingPosition,
    SeriesCover,
    VolumeSection,
)

BOOKMARK_KIND = "bookmark"


class LibraryRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def release(self) -> None:
        """읽기를 끝내 커넥션을 돌려준다 — 파일을 다 보낼 때까지 쥐면 느린 수신자 십여 명이 풀을 비운다."""
        await self.session.commit()

    # --- 권리 원장 집계 (ENT-HD-005) ----------------------------------------

    async def list_rights(self) -> list[ContentRight]:
        result = await self.session.execute(
            select(ContentRight).order_by(ContentRight.volume).execution_options(populate_existing=True)
        )
        return list(result.scalars().all())

    async def right_for(self, volume: str) -> ContentRight | None:
        """한 권의 권리. 기다리는 동안 철회된 권리를 보도록 세션에 남은 행도 다시 읽는다."""
        result = await self.session.execute(
            select(ContentRight).where(col(ContentRight.volume) == volume).execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def series_summary(self) -> list[tuple[str, int, int, int, int, int | None]]:
        """시리즈별 (key, registered, allowed, pending, withdrawn, chunk_count 합) — 1 쿼리.

        `chunk_count` 가 전부 NULL 이면 SUM 도 NULL 이라 미집계와 0 을 구분할 수 있다.
        """
        counted = func.count()
        result = await self.session.execute(
            select(
                ContentRight.book_series,
                counted,
                func.sum(_flag(ContentRight.status, "allowed")),
                func.sum(_flag(ContentRight.status, "pending")),
                func.sum(_flag(ContentRight.status, "withdrawn")),
                func.sum(ContentRight.chunk_count),
            )
            .where(ContentRight.book_series.is_not(None), ContentRight.book_series != "")
            .group_by(ContentRight.book_series)
        )
        rows: list[tuple[str, int, int, int, int, int | None]] = []
        for series, registered, allowed, pending, withdrawn, chunks in result.all():
            rows.append(
                (
                    str(series),
                    int(registered),
                    int(allowed or 0),
                    int(pending or 0),
                    int(withdrawn or 0),
                    None if chunks is None else int(chunks),
                )
            )
        return rows

    async def bulk_update_series(self, series: str, values: dict, *, commit: bool = True) -> int:
        """시리즈 전 행을 한 번에 갱신하고 갱신 건수를 돌려준다. 0 건이면 커밋하지 않는다."""
        result = await self.session.execute(
            update(ContentRight).where(ContentRight.book_series == series).values(**values, updated_at=utcnow())
        )
        updated = int(result.rowcount or 0)
        if updated == 0:
            await self.session.rollback()
            return 0
        if commit:
            await self.session.commit()
        else:
            await self.session.flush()
        return updated

    # --- 저작물 표지 (ENT-HD-027) --------------------------------------------

    async def series_covers(self) -> dict[str, SeriesCover]:
        """시리즈 키 → 표지. 서고 목록·관리자 요약이 1 쿼리로 함께 붙인다."""
        result = await self.session.execute(select(SeriesCover).execution_options(populate_existing=True))
        return {row.book_series: row for row in result.scalars().all()}

    async def get_cover(self, series: str) -> SeriesCover | None:
        return await self.session.get(SeriesCover, series, populate_existing=True)

    async def save_cover(self, row: SeriesCover) -> None:
        """flush 만 한다 — 감사 기록(`log_audit`)이 함께 커밋한다."""
        self.session.add(row)
        try:
            await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise

    async def delete_cover(self, row: SeriesCover) -> None:
        try:
            await self.session.delete(row)
            await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise

    # --- 장 목차 (ENT-HD-010) ------------------------------------------------

    async def list_sections(self, volume: str) -> list[VolumeSection]:
        result = await self.session.execute(
            select(VolumeSection).where(VolumeSection.volume == volume).order_by(VolumeSection.position)
        )
        return list(result.scalars().all())

    async def section_counts(self, volumes: Sequence[str]) -> dict[str, int]:
        """권별 장 수 — 목록 화면이 권마다 질의하지 않도록 1 쿼리로 모은다."""
        if not volumes:
            return {}
        result = await self.session.execute(
            select(VolumeSection.volume, func.count())
            .where(VolumeSection.volume.in_(list(volumes)))
            .group_by(VolumeSection.volume)
        )
        return {str(volume): int(count) for volume, count in result.all()}

    async def get_section_at(self, volume: str, chunk_index: int) -> VolumeSection | None:
        """해당 청크를 품는 구간. 편·장·절이 겹치면 가장 깊은(좁은) 단계를 고른다."""
        result = await self.session.execute(
            select(VolumeSection)
            .where(
                VolumeSection.volume == volume,
                VolumeSection.start_chunk_index <= chunk_index,
                VolumeSection.end_chunk_index >= chunk_index,
            )
            .order_by(VolumeSection.level.desc(), VolumeSection.position.desc())
            .limit(1)
        )
        return result.scalars().first()

    async def replace_auto_sections(self, volume: str, rows: list[VolumeSection]) -> None:
        """추출 스크립트(트랙 D)용 — `origin='auto'` 행만 교체하고 수기(`manual`) 행은 보존한다."""
        try:
            await self.session.execute(
                delete(VolumeSection).where(VolumeSection.volume == volume, VolumeSection.origin == "auto")
            )
            for row in rows:
                self.session.add(row)
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise

    # --- 이어 읽기 (ENT-HD-011) ---------------------------------------------

    async def list_positions(self, user_id: uuid.UUID, limit: int, volume: str | None = None) -> list[ReadingPosition]:
        statement = select(ReadingPosition).where(ReadingPosition.user_id == user_id)
        if volume is not None:
            statement = statement.where(ReadingPosition.volume == volume)
        result = await self.session.execute(statement.order_by(ReadingPosition.updated_at.desc()).limit(limit))
        return list(result.scalars().all())

    async def upsert_position(self, user_id: uuid.UUID, volume: str, chunk_index: int) -> ReadingPosition:
        result = await self.session.execute(
            select(ReadingPosition).where(ReadingPosition.user_id == user_id, ReadingPosition.volume == volume)
        )
        position = result.scalar_one_or_none()
        if position is None:
            position = ReadingPosition(user_id=user_id, volume=volume, chunk_index=chunk_index)
        else:
            position.chunk_index = chunk_index
            position.updated_at = utcnow()
        return await self._save(position)

    # --- 구절 형광펜 (ENT-HD-021) -------------------------------------------

    async def list_highlights(self, user_id: uuid.UUID, volume: str | None, limit: int) -> list[PassageHighlight]:
        statement = select(PassageHighlight).where(PassageHighlight.user_id == user_id)
        if volume is not None:
            statement = statement.where(PassageHighlight.volume == volume)
        result = await self.session.execute(statement.order_by(PassageHighlight.updated_at.desc()).limit(limit))
        return list(result.scalars().all())

    async def get_own_highlight(self, user_id: uuid.UUID, highlight_id: uuid.UUID) -> PassageHighlight | None:
        """본인 형광펜만 찾는다 — 남의 것은 없는 것과 같다."""
        result = await self.session.execute(
            select(PassageHighlight).where(PassageHighlight.id == highlight_id, PassageHighlight.user_id == user_id)
        )
        return result.scalar_one_or_none()

    async def save_highlight(self, highlight: PassageHighlight) -> PassageHighlight:
        return await self._save(highlight)

    async def delete_highlight(self, user_id: uuid.UUID, highlight_id: uuid.UUID) -> None:
        """본인 형광펜만 지운다. 없어도 조용히 지나간다(DELETE 는 멱등)."""
        await self.session.execute(
            delete(PassageHighlight).where(PassageHighlight.id == highlight_id, PassageHighlight.user_id == user_id)
        )
        await self.session.commit()

    # --- 북마크 (ENT-HD-012) ------------------------------------------------

    async def list_bookmarks(self, user_id: uuid.UUID, volume: str | None, limit: int) -> list[PassageMark]:
        statement = select(PassageMark).where(
            col(PassageMark.user_id) == user_id, col(PassageMark.kind) == BOOKMARK_KIND
        )
        if volume is not None:
            statement = statement.where(col(PassageMark.volume) == volume)
        result = await self.session.execute(statement.order_by(col(PassageMark.created_at).desc()).limit(limit))
        return list(result.scalars().all())

    async def add_bookmark(self, row: PassageMark) -> PassageMark:
        """같은 단락을 다시 보내면 있던 행을 돌려준다(두 번 누름·두 기기 동시 저장)."""
        user_id, chunk_id = row.user_id, row.chunk_id
        found = await self._get_bookmark(user_id, chunk_id)
        if found is not None:
            return found
        try:
            return await self._save(row)
        except IntegrityError:
            found = await self._get_bookmark(user_id, chunk_id)
            if found is None:
                raise
            return found

    async def _get_bookmark(self, user_id: uuid.UUID, chunk_id: str) -> PassageMark | None:
        result = await self.session.execute(
            select(PassageMark).where(
                col(PassageMark.user_id) == user_id,
                col(PassageMark.chunk_id) == chunk_id,
                col(PassageMark.kind) == BOOKMARK_KIND,
            )
        )
        return result.scalar_one_or_none()

    async def delete_bookmark(self, user_id: uuid.UUID, bookmark_id: uuid.UUID) -> None:
        """본인 북마크만 지운다. 없어도 조용히 지나간다(DELETE 는 멱등)."""
        await self.session.execute(
            delete(PassageMark).where(
                col(PassageMark.id) == bookmark_id,
                col(PassageMark.user_id) == user_id,
                col(PassageMark.kind) == BOOKMARK_KIND,
            )
        )
        await self.session.commit()

    async def sections_of(self, volumes: Sequence[str]) -> list[VolumeSection]:
        """여러 권의 목차 — 북마크 목록이 권마다 질의하지 않도록 1 쿼리로 모은다."""
        if not volumes:
            return []
        result = await self.session.execute(select(VolumeSection).where(col(VolumeSection.volume).in_(volumes)))
        return list(result.scalars().all())

    # --- 계정 삭제 (API-HD-011) ---------------------------------------------

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """UserDataPurger 규약 — 커밋하지 않는다. 사용자 저장 커밋에 함께 묶인다."""
        await self.session.execute(delete(PassageHighlight).where(PassageHighlight.user_id == user_id))
        await self.session.execute(delete(PassageMark).where(PassageMark.user_id == user_id))
        await self.session.execute(delete(ReadingPosition).where(ReadingPosition.user_id == user_id))

    async def _save[T: (ReadingPosition, PassageHighlight, PassageMark)](self, row: T) -> T:
        self.session.add(row)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(row)
        return row


def _flag(column, value: str):
    """SQLite·PG 양쪽에서 같은 결과를 내는 조건부 집계(1/0)."""
    return case((column == value, 1), else_=0)
