"""원문 화면·낭독·레거시 발췌의 조회 문맥과 표시 규칙을 소유한다."""

import uuid

from fastapi import HTTPException

from app.core.errors import NotFoundError
from app.core.config import settings
from app.modules.datasource.chunk_merge import merge_with_dedup
from app.modules.hoondok.reading.display_text import to_display_text
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_schemas import WordChunk, WordsResponse
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.library_schemas import WordSection
from app.modules.hoondok.reading.pagination import PAGE_MAX_CHUNKS, build_pages, page_of
from app.modules.qdrant import RawQdrantClient
from app.modules.qdrant.filters import (
    build_filter,
    field_match,
    field_match_any,
    field_range,
)
from app.modules.search.exceptions import SearchFailedError
from app.modules.search.hybrid import SearchResult, point_to_search_result


def qdrant_point_id(chunk_id: str) -> str | int | None:
    try:
        return str(uuid.UUID(chunk_id))
    except ValueError:
        if chunk_id.isdecimal() and 0 <= int(chunk_id) < 2**64:
            return int(chunk_id)
        return None


class ReaderContent:
    def __init__(
        self,
        repo: JourneyRepository | LibraryRepository,
        client: RawQdrantClient,
        sections: LibraryRepository | None = None,
    ):
        self.repo, self.client, self.sections = repo, client, sections

    async def allowed(self):
        return {
            right.volume: right
            for right in await self.repo.list_rights()
            if right.status == "allowed" and right.scope_full_text
        }

    async def words(
        self,
        volume: str,
        page: int,
        chunk_id: str | None,
        section: int | None = None,
        chunk_index: int | None = None,
    ) -> WordsResponse:
        """원문 한 구간. 위치 지정 우선순위는 chunk_id > section > chunk_index > page 다."""
        if volume not in await self.allowed():
            raise NotFoundError("원문을 찾을 수 없습니다")
        # 목차로 들어온 장은 그대로 현재 장이다 — 장 시작이 구간 경계와 어긋나도 앞 장을 보이지 않는다.
        requested: WordSection | None = None
        # Qdrant ID는 UUID 또는 unsigned integer뿐이다. 잘못된 ID도 조회 없이 404로 통일한다.
        point_id = qdrant_point_id(chunk_id) if chunk_id else None
        if chunk_id and point_id is None:
            raise NotFoundError("원문을 찾을 수 없습니다")
        target: int | None = chunk_index
        try:
            if point_id is not None:
                records = await self.client.retrieve(
                    settings.collection_name, ids=[point_id]
                )
                if not records or (records[0].payload or {}).get("volume") != volume:
                    raise NotFoundError("원문을 찾을 수 없습니다")
                index = (records[0].payload or {}).get("chunk_index")
                if not isinstance(index, int) or index < 0:
                    raise NotFoundError("원문을 찾을 수 없습니다")
                target = index
            volume_filter = build_filter(must=[field_match("volume", volume)])
            total = await self.client.count(
                settings.collection_name, count_filter=volume_filter, exact=True
            )
            sections = (
                await self.sections.list_sections(volume) if self.sections is not None else []
            )
            pages = build_pages(total, sections)
            if not chunk_id and section is not None:
                # chunk_id 가 우선이다 — 검색 결과 진입이 목차 선택보다 구체적이다.
                found = next((item for item in sections if item.position == section), None)
                if found is None:
                    raise NotFoundError("원문 구간을 찾을 수 없습니다")
                target = found.start_chunk_index
                requested = WordSection(
                    position=found.position, level=found.level, title=found.title
                )
            if target is not None:
                page = page_of(pages, target)
            if page < 1 or page > len(pages):
                raise NotFoundError("원문 구간을 찾을 수 없습니다")
            current = pages[page - 1]
            # 첫 청크의 겹침 머리를 자르려고 바로 앞 청크 하나를 더 읽는다(표시에는 넣지 않는다).
            lower = max(current.start - 1, 0)
            points, _ = await self.client.scroll(
                settings.collection_name,
                scroll_filter=build_filter(
                    must=[
                        field_match("volume", volume),
                        field_range("chunk_index", gte=lower, lt=current.end + 1),
                    ]
                ),
                limit=current.end + 1 - lower,
                with_vectors=False,
            )
        except HTTPException:
            raise
        except Exception:
            raise SearchFailedError("훈독 원문 조회 실패") from None
        current_right = (await self.allowed()).get(volume)
        if current_right is None:
            raise NotFoundError("원문을 찾을 수 없습니다")
        fetched = sorted(
            (point_to_search_result(p) for p in points), key=lambda r: r.chunk_index
        )
        previous = {r.chunk_index: r.text for r in fetched}
        ordered = [r for r in fetched if current.start <= r.chunk_index <= current.end]
        if not ordered:
            raise NotFoundError("원문 구간을 찾을 수 없습니다")
        # 표시 텍스트는 바로 앞 청크와의 겹침을 잘라낸다 — 구간 첫 청크도 같다(구간 경계와 상관없는 값).
        chunks = [
            WordChunk(
                chunk_id=r.chunk_id,
                chunk_index=r.chunk_index,
                text=r.text,
                display_text=self._display(r, previous.get(r.chunk_index - 1)),
            )
            for r in ordered
        ]
        body = merge_with_dedup(
            main_text=chunks[0].text, before=[], after=[c.text for c in chunks[1:]]
        ).merged_text
        following = pages[page] if page < len(pages) else None
        return WordsResponse(
            volume=volume,
            work_title=current_right.work_title,
            authority_grade=current_right.authority_grade,
            page=page,
            page_size=PAGE_MAX_CHUNKS,
            total_chunks=total,
            total_pages=len(pages),
            chunks=chunks,
            body=body,
            section=requested
            if requested is not None
            else await self._section_at(volume, chunks[0].chunk_index),
            section_part=current.part,
            section_parts=current.parts,
            next_page_size=following.size if following else None,
        )

    async def chunk_display_text(self, chunk_id: str) -> str | None:
        point_id = qdrant_point_id(chunk_id)
        if point_id is None:
            return None
        try:
            records = await self.client.retrieve(
                settings.collection_name, ids=[point_id]
            )
            if not records:
                return None
            current = point_to_search_result(records[0])
            if not isinstance(current.chunk_index, int) or current.chunk_index < 0:
                return None
            if current.volume not in await self.allowed():
                return None
            texts = await self._texts([current])
            return texts[(current.volume, current.chunk_id)]
        except Exception:
            raise SearchFailedError("훈독 원문 조회 실패") from None

    async def _texts(self, chunks: list[SearchResult]) -> dict[tuple[str, str], str]:
        wanted: dict[str, set[int]] = {}
        for chunk in chunks:
            if chunk.chunk_index > 0:
                wanted.setdefault(chunk.volume, set()).add(chunk.chunk_index - 1)
        previous = {}
        for volume, indices in wanted.items():
            points, _ = await self.client.scroll(
                settings.collection_name,
                scroll_filter=build_filter(
                    must=[
                        field_match("volume", volume),
                        field_match_any("chunk_index", sorted(indices)),
                    ]
                ),
                limit=len(indices),
                with_vectors=False,
            )
            for point in points:
                found = point_to_search_result(point)
                previous[(found.volume, found.chunk_index)] = found.text
        return {
            (chunk.volume, chunk.chunk_id): self._display(
                chunk, previous.get((chunk.volume, chunk.chunk_index - 1))
            )
            for chunk in chunks
        }

    @staticmethod
    def _display(chunk: SearchResult, previous: str | None) -> str:
        # 앞 청크와의 겹침은 늘 잘라낸다 — 같은 청크는 원문·카드·낭독 어디서나 같은 글로 보인다.
        return to_display_text(previous if chunk.chunk_index > 0 else None, chunk.text)

    async def _section_at(self, volume: str, chunk_index: int) -> WordSection | None:
        if self.sections is None:
            return None
        found = await self.sections.get_section_at(volume, chunk_index)
        if found is None:
            return None
        return WordSection(
            position=found.position, level=found.level, title=found.title
        )
