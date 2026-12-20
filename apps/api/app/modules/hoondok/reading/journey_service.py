"""신규 훈독 기능의 권리 게이트. 기존 채팅·편성에는 적용하지 않는다."""

import uuid
from collections.abc import Awaitable, Callable
from datetime import date, timedelta
from typing import Literal

from sqlalchemy.exc import IntegrityError

from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.core.common.clock import utcnow
from app.modules.hoondok.content_admin.candidates import filter_results
from app.modules.hoondok.reading.display_text import to_display_text
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.library_categories.library_categories_repository import LibraryCategoryRepository
from app.modules.hoondok.reading.library_schemas import LibraryCategoryPublic, LibraryCategoryRef, LibraryWork
from app.modules.hoondok.reading.library_series import series_title
from app.modules.hoondok.reading.library_service import cover_url, majority_grade
from app.modules.hoondok.reading.journey_schemas import (
    ContentRightInput,
    JeongseongTodayResponse,
    LibraryItem,
    LibraryResponse,
    WordSearchResponse,
    WordSearchResult,
    WordsResponse,
)
from app.modules.hoondok.models import ContentRight, JeongseongReading, SeriesCover
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.practice.schemas import DailyReadingPublic
from app.modules.hoondok.practice.service import today_kst
from app.modules.qdrant import RawQdrantClient
from app.modules.search.exceptions import SearchFailedError
from app.modules.search.hybrid import (
    SearchResult,
    hybrid_search,
)

from app.modules.hoondok.reading.reading_content import ReaderContent


class JourneyService:
    def __init__(
        self,
        repo: JourneyRepository,
        client: RawQdrantClient,
        periods: JeongseongRepository,
        today_fn: Callable[[], date] = today_kst,
        search_fn: Callable[..., Awaitable[list[SearchResult]]] = hybrid_search,
        library: LibraryRepository | None = None,
        categories: LibraryCategoryRepository | None = None,
    ) -> None:
        self.repo, self.client, self.periods = repo, client, periods
        self.today_fn, self.search_fn = today_fn, search_fn
        # 장 목차는 서고 리포가 갖는다. 없으면 API-HD-016 의 section 은 항상 None 이다.
        self.sections = library
        # 서고 분류(ENT-HD-041·042). 없으면 분류 없이 내려 화면은 분류 줄을 숨긴다.
        self.categories = categories

    async def allowed(
        self, scope: Literal["scope_search", "scope_full_text", "scope_jeongseong"]
    ) -> dict[str, ContentRight]:
        return {
            r.volume: r
            for r in await self.repo.list_rights()
            if r.status == "allowed" and getattr(r, scope)
        }

    async def list_rights(self) -> list[ContentRight]:
        return await self.repo.list_rights()

    async def save_right(
        self, data: ContentRightInput, right_id: uuid.UUID | None = None, *, commit: bool = True
    ) -> ContentRight:
        right = await self.repo.get_right(right_id) if right_id else ContentRight()
        if right is None:
            raise NotFoundError("권리 기록을 찾을 수 없습니다")
        for key, value in data.model_dump().items():
            setattr(right, key, value)
        right.updated_at = utcnow()
        try:
            return await self.repo.save_right(right, commit=commit)
        except IntegrityError:
            raise ConflictError("이미 등록된 저작물입니다") from None

    async def library(self) -> LibraryResponse:
        all_rights = await self.repo.list_rights()
        rights = {
            r.volume: r
            for r in all_rights
            if r.allows_search
        }
        # 표지 그림(ENT-HD-027)은 서고 리포가 읽는다. 없으면 모든 저작물이 글자 표지다.
        covers = await self.sections.series_covers() if self.sections else {}
        works = _works(all_rights, rights, covers)
        categories = await self._visible_categories()
        # 숨긴 분류의 시리즈는 보이는 분류 목록에 없으니 category=null("기타")이 된다.
        by_series = {key: c for c in categories for key in c.series}
        for work in works:
            cat = by_series.get(work.series)
            work.category = LibraryCategoryRef(id=cat.id, name=cat.name) if cat else None
        return LibraryResponse(
            works=works,
            categories=categories,
            items=[
                LibraryItem(
                    volume=r.volume,
                    work_title=r.work_title,
                    scope_search=r.scope_search,
                    scope_full_text=r.scope_full_text,
                    source_keys=r.source_keys,
                    book_series=r.book_series,
                    authority_grade=r.authority_grade,
                )
                for r in rights.values()
            ]
        )

    async def _visible_categories(self) -> list[LibraryCategoryPublic]:
        """보이는 서고 분류(순서 → 이름순)와 분류 안 순서대로의 시리즈 키."""
        if self.categories is None:
            return []
        visible = await self.categories.list_categories(visible_only=True)
        if not visible:
            return []
        series: dict[uuid.UUID, list[str]] = {}
        for row in await self.categories.list_series():
            series.setdefault(row.category_id, []).append(row.series_key)
        return [LibraryCategoryPublic(id=c.id, name=c.name, series=series.get(c.id, [])) for c in visible]

    async def _search(
        self, query: str, volumes: list[str], limit: int
    ) -> list[SearchResult]:
        if not volumes:
            return []
        try:
            return await self.search_fn(
                self.client, query, top_k=limit, volume_filter=volumes
            )
        except Exception:
            # 예외 메시지에 사용자 검색어나 공급자 URL이 포함될 수 있어 기록하지 않는다.
            raise SearchFailedError("훈독 검색 실패") from None

    async def search(self, query: str, limit: int) -> WordSearchResponse:
        if not query.strip():
            raise InvalidError("검색어를 입력해 주세요")
        results = await self._search(
            query.strip(), list(await self.allowed("scope_search")), limit
        )
        rights = await self.allowed("scope_search")
        return WordSearchResponse(
            results=[
                WordSearchResult(
                    chunk_id=r.chunk_id,
                    chunk_index=r.chunk_index,
                    text=r.text,
                    display_text=to_display_text(None, r.text),
                    volume=r.volume,
                    score=r.score,
                    work_title=rights[r.volume].work_title,
                    authority_grade=rights[r.volume].authority_grade,
                    can_read_full_text=rights[r.volume].scope_full_text,
                )
                for r in results
                if r.volume in rights
            ]
        )

    async def words(
        self,
        volume: str,
        page: int,
        chunk_id: str | None,
        section: int | None = None,
        at: int | None = None,
    ) -> WordsResponse:
        return await ReaderContent(self.repo, self.client, self.sections).words(volume, page, chunk_id, section, at)

    async def chunk_display_text(self, chunk_id: str) -> str | None:
        return await ReaderContent(self.repo, self.client, self.sections).chunk_display_text(chunk_id)

    async def today(self, user_id: uuid.UUID) -> JeongseongTodayResponse:
        today = self.today_fn()
        period = await self.periods.get_active(user_id)
        if period is None or today >= period.started_on + timedelta(
            days=period.duration_days
        ):
            return JeongseongTodayResponse(
                date=today, status="none", reason="no_period"
            )
        period_id = period.id
        if today < period.started_on:
            return JeongseongTodayResponse(
                date=today, status="none", reason="upcoming", period_id=period_id
            )
        reading = await self.repo.get_reading(period_id, today)
        if reading is None:
            results = await self._search(
                period.topic, list(await self.allowed("scope_jeongseong")), 300
            )
            rights = await self.allowed("scope_jeongseong")
            # 외부 검색은 잠금 없이 한 번만 한다. 저장 경쟁 판정은 기간 잠금 안에서 한다.
            if not await self.repo.lock_active_period(period_id):
                await self.repo.release()
                return JeongseongTodayResponse(
                    date=today, status="none", reason="no_period"
                )
            winner = await self.repo.get_reading(period_id, today)
            if winner is not None:
                reading = winner
            else:
                previous = await self.repo.list_readings(period_id)
                used_ids = {r.chunk_id for r in previous}
                used_bodies = {"".join(r.body.split()) for r in previous}
                eligible = [
                    r
                    for r in results
                    if r.volume in rights
                    and r.chunk_id not in used_ids
                    and "".join(r.text.split()) not in used_bodies
                ]
                candidates = filter_results(eligible, min_len=50, max_len=300, limit=1)
                if not candidates:
                    await self.repo.release()
                    return JeongseongTodayResponse(
                        date=today,
                        status="none",
                        reason="no_candidates",
                        period_id=period_id,
                    )
                candidate = candidates[0]
                result = next(
                    r for r in eligible if r.chunk_id == candidate["chunk_id"]
                )
                # 카테고리 이름을 화자로 추정하지 않는다. 원문에 확인된 메타가 없으면 미확인.
                current_period = await self.periods.get_active(user_id)
                if current_period is None or current_period.id != period_id:
                    await self.repo.release()
                    return JeongseongTodayResponse(
                        date=today, status="none", reason="no_period"
                    )
                reading = await self.repo.save_reading(
                    JeongseongReading(
                        period_id=period_id,
                        reading_date=today,
                        volume=result.volume,
                        chunk_id=result.chunk_id,
                        body=result.text,
                        title=candidate["suggested_title"],
                        work_title=rights[result.volume].work_title,
                        authority_grade=rights[result.volume].authority_grade,
                    )
                )
        current_period = await self.periods.get_active(user_id)
        if reading is None or current_period is None or current_period.id != period_id:
            return JeongseongTodayResponse(
                date=today, status="none", reason="no_period"
            )
        if reading.volume not in await self.allowed("scope_jeongseong"):
            return JeongseongTodayResponse(
                date=today,
                status="withdrawn",
                reason="rights_withdrawn",
                period_id=period_id,
            )
        return JeongseongTodayResponse(
            date=today,
            status="available",
            period_id=period_id,
            reading=DailyReadingPublic(
                id=reading.id,
                reading_date=today,
                title=reading.title,
                body=reading.body,
                speaker=reading.speaker,
                spoken_on=reading.spoken_on,
                work_title=reading.work_title,
                edition=reading.edition,
                authority_grade=reading.authority_grade,
                review_status="unverified",
                estimated_minutes=reading.estimated_minutes,
            ),
        )

    async def save_right_with_audit(self, data: ContentRightInput, audit: AdminService, actor_id: uuid.UUID, right_id: uuid.UUID | None = None) -> ContentRight:
        right = await self.save_right(data, right_id, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="content_right.update" if right_id else "content_right.create",
            target_table="content_rights",
            target_id=right.id,
            changes=data.model_dump(mode="json"),
        )
        return right


def _works(
    all_rights: list[ContentRight],
    visible: dict[str, ContentRight],
    covers: dict[str, SeriesCover] | None = None,
) -> list[LibraryWork]:
    """API-HD-014 확장 — 허용 권이 1건 이상인 시리즈만 집계한다.

    `volume_count` 는 원장에 등록된 전체 권 수(status 무관)고 `allowed_count` 는 지금 열려 있는 권 수다.
    `book_series` 가 비어 있는 행은 저작물로 묶을 수 없어 works 에서 제외한다(items 에는 그대로 남는다).
    """
    registered: dict[str, int] = {}
    for right in all_rights:
        if right.book_series:
            registered[right.book_series] = registered.get(right.book_series, 0) + 1
    grouped: dict[str, list[ContentRight]] = {}
    for right in visible.values():
        if right.book_series:
            grouped.setdefault(right.book_series, []).append(right)
    works = [
        LibraryWork(
            series=series,
            title=series_title(series),
            volume_count=registered.get(series, len(rows)),
            allowed_count=len(rows),
            authority_grade=majority_grade([r.authority_grade for r in rows]),  # type: ignore[arg-type]
            scope_search=any(r.scope_search for r in rows),
            scope_full_text=any(r.scope_full_text for r in rows),
            cover_url=cover_url((covers or {}).get(series)),
        )
        for series, rows in grouped.items()
    ]
    works.sort(key=lambda w: w.title)
    return works
