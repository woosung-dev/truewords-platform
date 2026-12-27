"""말씀 서고 3계층·읽기 기록 (API-HD-023~028·053·155). 권리 게이트는 API-HD-016 과 같은 기준을 쓴다."""

import uuid
from collections import Counter
from pathlib import Path
from urllib.parse import quote

from fastapi.concurrency import run_in_threadpool
from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.config import settings
from app.core.errors import NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.media import read_image
from app.modules.hoondok.models import (
    ContentRight,
    PassageHighlight,
    PassageMark,
    SeriesCover,
    VolumeSection,
)
from app.modules.hoondok.reading.library_repository import BOOKMARK_KIND, LibraryRepository
from app.modules.hoondok.reading.library_schemas import (
    BookmarkInput,
    BookmarkItem,
    BookmarksResponse,
    BulkRightsInput,
    BulkRightsResponse,
    HighlightInput,
    HighlightItem,
    HighlightPatch,
    HighlightsResponse,
    ReadingPositionItem,
    ReadingPositionsResponse,
    SectionItem,
    SectionsResponse,
    SeriesCoverResponse,
    SeriesDetailResponse,
    SeriesSummaryItem,
    SeriesSummaryResponse,
    SeriesVolume,
)
from app.modules.hoondok.reading.library_series import series_title, volume_label, volume_sort_key
from app.modules.qdrant import RawQdrantClient

DEFAULT_GRADE = "R"
COVER_NOT_FOUND = "표지를 찾을 수 없습니다"


def cover_url(cover: SeriesCover | None, admin: bool = False) -> str | None:
    """표지 주소. 파일을 바꿀 때마다 이름(uuid)이 바뀌어 `v` 도 바뀐다 — 공개 주소는 오래 캐시해도 된다."""
    if cover is None:
        return None
    prefix = "/api/backend/admin/hoondok/content-rights/series" if admin else "/api/backend/hoondok/library"
    return f"{prefix}/{quote(cover.book_series, safe='')}/cover?v={Path(cover.image_filename).stem}"


def _clean_note(note: str | None) -> str | None:
    """메모는 앞뒤 공백을 걷고, 비었으면 메모가 없는 것(None)으로 둔다."""
    if note is None:
        return None
    return note.strip() or None


def majority_grade(grades: list[str]) -> str:
    """최빈 등급. 동률이거나 비어 있으면 가장 보수적인 R 로 둔다(계획 §2-11)."""
    if not grades:
        return DEFAULT_GRADE
    ranked = Counter(grades).most_common()
    if len(ranked) > 1 and ranked[0][1] == ranked[1][1]:
        return DEFAULT_GRADE
    return ranked[0][0]


class LibraryService:
    def __init__(self, repo: LibraryRepository, client: RawQdrantClient, media_dir: str | Path | None = None) -> None:
        self.repo = repo
        # 표시 목록의 발췌(API-HD-026 `excerpt=true`)만 Qdrant 를 읽는다.
        self.client = client
        # 저작물 표지 그림 폴더(ENT-HD-027). 운영은 요약 이미지 볼륨의 하위 폴더다.
        self.media_dir = Path(media_dir or settings.hoondok_series_cover_media_dir)

    # --- 권리 게이트 ---------------------------------------------------------

    async def _rights(self) -> list[ContentRight]:
        return await self.repo.list_rights()

    @staticmethod
    def _is_visible(right: ContentRight) -> bool:
        return right.allows_search

    @staticmethod
    def _is_full_text(right: ContentRight | None) -> bool:
        """원문(full_text)까지 열린 권 — `_readable`·표시 발췌와 같은 기준. 형광펜 `readable` 이 쓴다."""
        return right is not None and right.allows_full_text

    async def _readable(self, volume: str) -> ContentRight:
        """원문(full_text)이 열린 권만 통과. 아니면 존재 자체를 알리지 않는 404."""
        right = await self.repo.right_for(volume)
        if right is None or not right.allows_full_text:
            raise NotFoundError("원문을 찾을 수 없습니다")
        return right

    # --- API-HD-023 시리즈 상세 ---------------------------------------------

    async def series_detail(self, series: str) -> SeriesDetailResponse:
        rights = [r for r in await self._rights() if r.book_series == series and self._is_visible(r)]
        if not rights:
            raise NotFoundError("저작물을 찾을 수 없습니다")
        counts = await self.repo.section_counts([r.volume for r in rights])
        volumes = [
            SeriesVolume(
                volume=r.volume,
                label=volume_label(r.volume, series, r.work_title),
                total_chunks=r.chunk_count,
                section_count=counts.get(r.volume, 0),
                scope_full_text=r.scope_full_text,
            )
            for r in rights
        ]
        volumes.sort(key=lambda v: volume_sort_key(v.volume, series, v.label))
        return SeriesDetailResponse(
            series=series,
            title=series_title(series),
            authority_grade=majority_grade([r.authority_grade for r in rights]),  # type: ignore[arg-type]
            volumes=volumes,
        )

    # --- API-HD-024 장 목차 --------------------------------------------------

    async def sections(self, volume: str) -> SectionsResponse:
        await self._readable(volume)
        rows = await self.repo.list_sections(volume)
        return SectionsResponse(
            volume=volume,
            sections=[
                SectionItem(
                    position=row.position,
                    level=row.level,
                    title=row.title,
                    start_chunk_index=row.start_chunk_index,
                    end_chunk_index=row.end_chunk_index,
                    spoken_on=row.spoken_on,
                    place=row.place,
                )
                for row in rows
            ],
        )

    # --- API-HD-025 이어 읽기 ------------------------------------------------

    @staticmethod
    def _label_of(volume: str, rights: dict[str, ContentRight]) -> tuple[str, str | None, str]:
        """표시용 (work_title, series, label). 권리가 사라진 권도 목록에서는 볼륨 키로 보여 준다.

        원장은 목록 진입점에서 1회만 읽어 dict 로 넘긴다 — 행마다 전량 재조회하면 N+1 이다.
        """
        right = rights.get(volume)
        if right is None:
            return (volume, None, volume)
        series = right.book_series or None
        return (
            right.work_title,
            series,
            volume_label(volume, series or "", right.work_title),
        )

    async def _rights_by_volume(self) -> dict[str, ContentRight]:
        return {right.volume: right for right in await self._rights()}

    async def list_positions(
        self, user_id: uuid.UUID, limit: int, volume: str | None = None
    ) -> ReadingPositionsResponse:
        rows = await self.repo.list_positions(user_id, limit, volume)
        rights = await self._rights_by_volume()
        items = []
        for row in rows:
            work_title, series, label = self._label_of(row.volume, rights)
            items.append(
                ReadingPositionItem(
                    volume=row.volume,
                    chunk_index=row.chunk_index,
                    updated_at=row.updated_at,
                    work_title=work_title,
                    series=series,
                    label=label,
                )
            )
        return ReadingPositionsResponse(items=items)

    async def save_position(self, user_id: uuid.UUID, volume: str, chunk_index: int) -> ReadingPositionItem:
        right = await self._readable(volume)
        # 저장이 롤백되면 right 가 만료된다 — 쓸 값을 먼저 꺼내 둔다
        work_title, series = right.work_title, right.book_series or None
        try:
            row = await self.repo.upsert_position(user_id, volume, chunk_index)
        except IntegrityError:
            # 같은 권의 첫 위치를 동시에 저장한 경우, 다시 하면 있는 행을 고친다
            row = await self.repo.upsert_position(user_id, volume, chunk_index)
        return ReadingPositionItem(
            volume=row.volume,
            chunk_index=row.chunk_index,
            updated_at=row.updated_at,
            work_title=work_title,
            series=series,
            label=volume_label(volume, series or "", work_title),
        )

    # --- API-HD-053 구절 형광펜 ----------------------------------------------

    @staticmethod
    def _highlight_item(row: PassageHighlight, work_title: str, label: str, readable: bool) -> HighlightItem:
        return HighlightItem(
            id=str(row.id),
            volume=row.volume,
            chunk_id=row.chunk_id,
            start_chunk_index=row.start_chunk_index,
            start_offset=row.start_offset,
            end_chunk_index=row.end_chunk_index,
            end_offset=row.end_offset,
            quote=row.quote,
            color=row.color,
            note=row.note,
            created_at=row.created_at,
            updated_at=row.updated_at,
            work_title=work_title,
            label=label,
            readable=readable,
        )

    async def list_highlights(self, user_id: uuid.UUID, volume: str | None, limit: int) -> HighlightsResponse:
        """권리가 닫힌 권의 형광펜도 목록에서 빼지 않는다(원문 뷰 동작 유지) — `readable` 만 false 로 알린다."""
        rows = await self.repo.list_highlights(user_id, volume, limit)
        rights = await self._rights_by_volume()
        items = []
        for row in rows:
            work_title, _series, label = self._label_of(row.volume, rights)
            readable = self._is_full_text(rights.get(row.volume))
            items.append(self._highlight_item(row, work_title, label, readable))
        return HighlightsResponse(items=items)

    async def create_highlight(self, user_id: uuid.UUID, data: HighlightInput) -> HighlightItem:
        right = await self._readable(data.volume)
        row = await self.repo.save_highlight(
            PassageHighlight(
                user_id=user_id,
                volume=data.volume,
                chunk_id=data.chunk_id,
                start_chunk_index=data.start_chunk_index,
                start_offset=data.start_offset,
                end_chunk_index=data.end_chunk_index,
                end_offset=data.end_offset,
                quote=data.quote,
                color=data.color,
                note=_clean_note(data.note),
            )
        )
        series = right.book_series or None
        return self._highlight_item(
            row,
            right.work_title,
            volume_label(row.volume, series or "", right.work_title),
            readable=True,  # _readable 을 통과했다
        )

    async def update_highlight(
        self, user_id: uuid.UUID, highlight_id: uuid.UUID, data: HighlightPatch
    ) -> HighlightItem:
        """보낸 필드만 바꾼다. 권리가 닫힌 권의 형광펜도 색·메모는 고칠 수 있다(목록과 같은 기준)."""
        row = await self.repo.get_own_highlight(user_id, highlight_id)
        if row is None:
            raise NotFoundError("형광펜을 찾을 수 없습니다")
        if "color" in data.model_fields_set and data.color is not None:
            row.color = data.color
        if "note" in data.model_fields_set:
            row.note = _clean_note(data.note)
        row.updated_at = utcnow()
        row = await self.repo.save_highlight(row)
        rights = await self._rights_by_volume()
        work_title, _series, label = self._label_of(row.volume, rights)
        return self._highlight_item(row, work_title, label, self._is_full_text(rights.get(row.volume)))

    async def delete_highlight(self, user_id: uuid.UUID, highlight_id: uuid.UUID) -> None:
        await self.repo.delete_highlight(user_id, highlight_id)

    # --- API-HD-155 북마크 ---------------------------------------------------

    @staticmethod
    def _bookmark_item(
        row: PassageMark, work_title: str, label: str, readable: bool, section_title: str | None
    ) -> BookmarkItem:
        """원문이 닫힌 권은 본문 앞부분과 장 제목을 내보내지 않는다."""
        return BookmarkItem(
            id=str(row.id),
            volume=row.volume,
            chunk_id=row.chunk_id,
            chunk_index=row.chunk_index,
            excerpt=row.excerpt if readable else None,
            section_title=section_title if readable else None,
            created_at=row.created_at,
            work_title=work_title,
            label=label,
            readable=readable,
        )

    async def list_bookmarks(self, user_id: uuid.UUID, volume: str | None, limit: int) -> BookmarksResponse:
        rows = await self.repo.list_bookmarks(user_id, volume, limit)
        rights = await self._rights_by_volume()
        sections: dict[str, list[VolumeSection]] = {}
        for section in await self.repo.sections_of(sorted({row.volume for row in rows})):
            sections.setdefault(section.volume, []).append(section)
        items = []
        for row in rows:
            work_title, _series, label = self._label_of(row.volume, rights)
            # 편·장·절이 겹치면 가장 좁은 칸(get_section_at 과 같은 규칙)
            holding = [
                s for s in sections.get(row.volume, []) if s.start_chunk_index <= row.chunk_index <= s.end_chunk_index
            ]
            narrowest = max(holding, key=lambda s: (s.level, s.position), default=None)
            items.append(
                self._bookmark_item(
                    row,
                    work_title,
                    label,
                    self._is_full_text(rights.get(row.volume)),
                    narrowest.title if narrowest else None,
                )
            )
        return BookmarksResponse(items=items)

    async def add_bookmark(self, user_id: uuid.UUID, data: BookmarkInput) -> BookmarkItem:
        right = await self._readable(data.volume)
        # 저장이 롤백되면 right 가 만료된다 — 쓸 값을 먼저 꺼내 둔다
        work_title, book_series = right.work_title, right.book_series or ""
        row = await self.repo.add_bookmark(
            PassageMark(
                user_id=user_id,
                volume=data.volume,
                chunk_id=data.chunk_id,
                chunk_index=data.chunk_index,
                kind=BOOKMARK_KIND,
                excerpt=data.excerpt.strip() or None,
            )
        )
        section = await self.repo.get_section_at(row.volume, row.chunk_index)
        label = volume_label(row.volume, book_series, work_title)
        return self._bookmark_item(row, work_title, label, True, section.title if section else None)

    async def delete_bookmark(self, user_id: uuid.UUID, bookmark_id: uuid.UUID) -> None:
        await self.repo.delete_bookmark(user_id, bookmark_id)

    # --- API-HD-027·028 admin ------------------------------------------------

    async def bulk_update(self, data: BulkRightsInput, *, commit: bool = True) -> tuple[BulkRightsResponse, uuid.UUID]:
        """시리즈 전 행 갱신 후 (응답, 대표 행 id) — 감사 로그의 target_id 로 쓴다."""
        rows = [r for r in await self._rights() if r.book_series == data.book_series]
        if not rows:
            raise NotFoundError("저작물을 찾을 수 없습니다")
        values: dict = {
            "status": data.status,
            "scope_search": data.scope_search,
            "scope_full_text": data.scope_full_text,
            "scope_jeongseong": data.scope_jeongseong,
        }
        if data.authority_grade is not None:
            values["authority_grade"] = data.authority_grade
        updated = await self.repo.bulk_update_series(data.book_series, values, commit=commit)
        return BulkRightsResponse(book_series=data.book_series, updated=updated), rows[0].id

    async def series_summary(self) -> SeriesSummaryResponse:
        rows = await self.repo.series_summary()
        covers = await self.repo.series_covers()
        items = [
            SeriesSummaryItem(
                series=series,
                title=series_title(series),
                registered=registered,
                allowed=allowed,
                pending=pending,
                withdrawn=withdrawn,
                chunk_count=chunks,
                cover_url=cover_url(covers.get(series), admin=True),
            )
            for series, registered, allowed, pending, withdrawn, chunks in rows
        ]
        items.sort(key=lambda i: i.title)
        return SeriesSummaryResponse(items=items)

    async def bulk_update_with_audit(
        self, data: BulkRightsInput, audit: AdminService, actor_id: uuid.UUID
    ) -> BulkRightsResponse:
        result, target_id = await self.bulk_update(data, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="content_right.bulk",
            target_table="content_rights",
            target_id=target_id,  # 시리즈 대표 행 — 실제 범위는 changes 의 book_series·updated 가 갖는다
            changes={**data.model_dump(mode="json"), "updated": result.updated},
        )
        return result

    # --- API-HD-091·092 저작물 표지 ------------------------------------------

    async def cover_file(self, series: str, *, admin: bool = False) -> tuple[Path, str]:
        """공개 요청은 서고에 보이는 시리즈(허용 권 1건 이상)의 표지만 준다."""
        if not admin and not any(r.book_series == series and self._is_visible(r) for r in await self._rights()):
            raise NotFoundError(COVER_NOT_FOUND)
        cover = await self.repo.get_cover(series)
        if cover is None:
            raise NotFoundError(COVER_NOT_FOUND)
        path = self.media_dir / cover.image_filename
        if not path.is_file():
            raise NotFoundError(COVER_NOT_FOUND)
        await self.repo.release()
        return path, cover.image_mime

    async def _series_anchor(self, series: str) -> uuid.UUID:
        """원장에 있는 시리즈의 대표 행 id — 감사 로그 target_id. 없는 시리즈는 404."""
        rows = [r for r in await self._rights() if r.book_series == series]
        if not rows:
            raise NotFoundError("저작물을 찾을 수 없습니다")
        return rows[0].id

    def _unlink(self, name: str | None) -> None:
        if name:
            (self.media_dir / name).unlink(missing_ok=True)

    async def replace_cover(
        self, series: str, blob: bytes, audit: AdminService, actor_id: uuid.UUID
    ) -> SeriesCoverResponse:
        """표지 그림 올리기·바꾸기. 검사는 AI 훈독 그림·배경음 그림과 같다(PNG·JPEG·WebP, 10MB).

        새 파일을 먼저 쓰고 레코드 flush 뒤 감사 기록이 커밋한다. 실패하면 새 파일을 지우고, 성공하면 옛 파일을 지운다.
        """
        target_id = await self._series_anchor(series)
        mime, ext, width, height = await run_in_threadpool(read_image, blob)
        self.media_dir.mkdir(parents=True, exist_ok=True)
        name = f"{uuid.uuid4()}.{ext}"
        (self.media_dir / name).write_bytes(blob)
        cover = await self.repo.get_cover(series)
        old = cover.image_filename if cover else None
        try:
            if cover is None:
                cover = SeriesCover(book_series=series, image_filename=name, image_mime=mime)
            else:
                cover.image_filename, cover.image_mime, cover.updated_at = name, mime, utcnow()
            await self.repo.save_cover(cover)
            await audit.log_audit(
                admin_user_id=actor_id,
                action="series_cover.replace",
                target_table="hoondok_series_covers",
                target_id=target_id,  # 시리즈 대표 권리 행 — 실제 대상은 changes 의 book_series
                changes={"book_series": series, "mime": mime, "bytes": len(blob), "width": width, "height": height},
            )
        except Exception:
            self._unlink(name)
            raise
        self._unlink(old)
        return SeriesCoverResponse(series=series, cover_url=cover_url(cover, admin=True))

    async def delete_cover(self, series: str, audit: AdminService, actor_id: uuid.UUID) -> SeriesCoverResponse:
        """표지를 지우면 화면은 글자 표지로 돌아간다. 표지가 없어도 같은 응답(멱등)."""
        target_id = await self._series_anchor(series)
        cover = await self.repo.get_cover(series)
        if cover is not None:
            name = cover.image_filename
            await self.repo.delete_cover(cover)
            await audit.log_audit(
                admin_user_id=actor_id,
                action="series_cover.delete",
                target_table="hoondok_series_covers",
                target_id=target_id,
                changes={"book_series": series},
            )
            # 감사 기록이 커밋한 뒤 파일을 지운다 — 커밋이 실패하면 레코드와 파일이 함께 남는다.
            self._unlink(name)
        return SeriesCoverResponse(series=series, cover_url=None)
