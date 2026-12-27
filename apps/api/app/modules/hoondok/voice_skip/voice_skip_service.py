"""낭독 제외 항목과 책별 설정 (API-HD-157~164).

항목은 이름과 정규식 목록이고 모든 책이 함께 쓴다. 읽을지 말지는 책마다 정한다 — 새 책과 새 항목은 읽는 상태로
시작한다. 정규식을 고치면 그 항목을 안 읽는 책의 소리만 달라지므로, 저장하기 전에 달라지는 곳을 보여 준다.
쓰기는 log_audit 가 한 번에 커밋한다(감사 기록 없는 변경을 남기지 않는다).
"""

import re
import uuid

from sqlalchemy.exc import IntegrityError

from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.models import ContentRight
from app.modules.hoondok.reading.library_series import series_title, volume_label, volume_sort_key
from app.modules.hoondok.voice_skip.corpus import Book, Corpus, CorpusCache, Hit, PatternError
from app.modules.hoondok.voice_skip.voice_skip_repository import VoiceSkipItem, VoiceSkipRepository
from app.modules.hoondok.voice_skip.voice_skip_schemas import (
    PatternPreview,
    PreviewBook,
    SkipSnippet,
    VoiceSkipBook,
    VoiceSkipBookItem,
    VoiceSkipBookItems,
    VoiceSkipBookWrite,
    VoiceSkipCount,
    VoiceSkipCounts,
    VoiceSkipItemResponse,
    VoiceSkipItemWrite,
    VoiceSkipOverview,
    VoiceSkipPreview,
    VoiceSkipPreviewInput,
)
from app.modules.qdrant import RawQdrantClient

ITEM_NOT_FOUND = "항목을 찾을 수 없어요"
BOOK_NOT_FOUND = "원문을 공개한 책이 아니에요"
DUPLICATE = "같은 이름의 항목이 있어요"
BUILTIN = "처음부터 있던 항목은 지울 수 없어요"
PATTERN_MESSAGES = {
    "invalid": "정규식이 올바르지 않아요",
    "too_broad": "너무 넓거나 오래 걸리는 정규식이에요",
}
TARGET_TABLE = "hoondok_voice_skip_items"
MAX_EXAMPLES = 50


def _label(right: ContentRight) -> str:
    return volume_label(right.volume, right.book_series or "", right.work_title)


def _shape(text: str) -> str:
    """숫자·한글·한자를 한 글자로 줄인 모양. 같은 모양의 예문만 잇달아 보이지 않게 고르는 데 쓴다."""
    return re.sub(r"\s+", " ", re.sub(r"[一-龥]+", "漢", re.sub(r"[가-힣]+", "가", re.sub(r"\d+", "0", text))))


def _snippet(book: Book, hits: list[Hit], at: int) -> SkipSnippet:
    found = book.snippet(hits, at)
    return SkipSnippet(before=found.before, skipped=found.skipped, after=found.after)


def _examples(book: Book, hits: list[Hit]) -> list[SkipSnippet]:
    """모양이 서로 다른 것부터 담는다 — 처음 몇 개만 보고도 잘못 잡은 것을 알아채게."""
    first: dict[str, int] = {}
    for at, hit in enumerate(hits):
        first.setdefault(_shape(book.chunks[hit.chunk][hit.start : hit.end]), at)
    chosen = list(first.values())[:MAX_EXAMPLES]
    seen = set(chosen)
    chosen += [at for at in range(len(hits)) if at not in seen][: MAX_EXAMPLES - len(chosen)]
    return [_snippet(book, hits, at) for at in chosen]


class VoiceSkipService:
    def __init__(self, repo: VoiceSkipRepository, client: RawQdrantClient, corpus: CorpusCache) -> None:
        self.repo, self.client, self.corpus = repo, client, corpus

    async def _open_rights(self) -> list[ContentRight]:
        """공개한 책 — 저작물 제목순, 그 안에서는 권 순서."""

        def order(right: ContentRight) -> tuple[str, tuple[int, str]]:
            series = right.book_series or ""
            return series_title(series), volume_sort_key(right.volume, series, _label(right))

        return sorted(await self.repo.list_open_rights(), key=order)

    async def _item(self, item_id: uuid.UUID) -> VoiceSkipItem:
        item = next((i for i in await self.repo.list_items() if i.id == item_id), None)
        if item is None:
            raise NotFoundError(ITEM_NOT_FOUND)
        return item

    async def overview(self) -> VoiceSkipOverview:
        settings = await self.repo.list_settings()
        items = await self.repo.list_items()
        return VoiceSkipOverview(
            items=[VoiceSkipItemResponse(**vars(item)) for item in items],
            books=[
                VoiceSkipBook(
                    volume=right.volume,
                    title=_label(right),
                    series=right.book_series,
                    skip_item_ids=[i.id for i in items if i.id in settings.get(right.volume, set())],
                )
                for right in await self._open_rights()
            ],
        )

    async def counts(self) -> VoiceSkipCounts:
        items = await self.repo.list_items()
        volumes = [right.volume for right in await self._open_rights()]
        await self.repo.release()

        def count(corpus: Corpus) -> list[VoiceSkipCount]:
            return [
                VoiceSkipCount(item_id=i.id, count=sum(len(corpus.found(v, i.patterns)) for v in volumes))
                for i in items
            ]

        return VoiceSkipCounts(items=await self.corpus.run(self.client, volumes, count))

    async def book_items(self, volume: str) -> VoiceSkipBookItems:
        items = await self.repo.list_items()
        volumes = [right.volume for right in await self._open_rights()]
        await self.repo.release()
        if volume not in volumes:
            raise NotFoundError(BOOK_NOT_FOUND)

        def look(corpus: Corpus) -> list[VoiceSkipBookItem]:
            result = []
            for item in items:
                hits = corpus.found(volume, item.patterns)
                # 책 첫머리보다 본문에 가까운 예문이 나오게 앞에서 3분의 1 자리를 고른다.
                example = _snippet(corpus.books[volume], hits, len(hits) // 3) if hits else None
                result.append(VoiceSkipBookItem(item_id=item.id, count=len(hits), example=example))
            return result

        return VoiceSkipBookItems(items=await self.corpus.run(self.client, volumes, look))

    async def save_book(self, data: VoiceSkipBookWrite, audit: AdminService, actor_id: uuid.UUID) -> VoiceSkipBook:
        right = next((r for r in await self.repo.list_open_rights() if r.volume == data.volume), None)
        if right is None:
            raise NotFoundError(BOOK_NOT_FOUND)
        wanted = set(data.skip_item_ids)
        chosen = [item for item in await self.repo.list_items() if item.id in wanted]
        if len(chosen) != len(wanted):
            raise InvalidError(ITEM_NOT_FOUND)
        right_id, series, title = right.id, right.book_series, _label(right)
        await self.repo.replace_settings(data.volume, wanted)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="voice_skip.book",
            target_table="content_rights",
            target_id=right_id,
            changes={"volume": data.volume, "skip": [item.name for item in chosen]},
        )
        return VoiceSkipBook(volume=data.volume, title=title, series=series, skip_item_ids=[i.id for i in chosen])

    async def _check_item(self, data: VoiceSkipItemWrite, own_id: uuid.UUID | None) -> None:
        """이름이 겹치면 409, 쓸 수 없는 정규식이면 422. 낭독할 때 느린 식이 없도록 공개한 책 전체에서 먼저 돌려 본다."""
        if any(i.name == data.name and i.id != own_id for i in await self.repo.list_items()):
            raise ConflictError(DUPLICATE)
        volumes = [right.volume for right in await self._open_rights()]
        await self.repo.release()

        def scan(corpus: Corpus) -> None:
            for pattern in data.patterns:
                corpus.hits(pattern)

        try:
            await self.corpus.run(self.client, volumes, scan)
        except PatternError as error:
            raise InvalidError(PATTERN_MESSAGES[error.code]) from None

    async def create_item(
        self, data: VoiceSkipItemWrite, audit: AdminService, actor_id: uuid.UUID
    ) -> VoiceSkipItemResponse:
        await self._check_item(data, None)
        try:
            item = await self.repo.add_item(data.name, data.patterns)
        except IntegrityError:  # 같은 이름을 동시에 만들었다
            raise ConflictError(DUPLICATE) from None
        await audit.log_audit(
            admin_user_id=actor_id,
            action="voice_skip.create",
            target_table=TARGET_TABLE,
            target_id=item.id,
            changes=data.model_dump(),
        )
        return VoiceSkipItemResponse(**vars(item))

    async def update_item(
        self, item_id: uuid.UUID, data: VoiceSkipItemWrite, audit: AdminService, actor_id: uuid.UUID
    ) -> VoiceSkipItemResponse:
        before = await self._item(item_id)
        await self._check_item(data, item_id)
        try:
            await self.repo.update_item(item_id, data.name, data.patterns)
        except IntegrityError:
            raise ConflictError(DUPLICATE) from None
        await audit.log_audit(
            admin_user_id=actor_id,
            action="voice_skip.update",
            target_table=TARGET_TABLE,
            target_id=item_id,
            # 고치기 전 식도 남긴다 — 되돌릴 때 여기서 찾는다.
            changes={"before": {"name": before.name, "patterns": before.patterns}, "after": data.model_dump()},
        )
        return VoiceSkipItemResponse(id=item_id, name=data.name, patterns=data.patterns, is_builtin=before.is_builtin)

    async def delete_item(self, item_id: uuid.UUID, audit: AdminService, actor_id: uuid.UUID) -> None:
        item = await self._item(item_id)
        if item.is_builtin:
            raise ConflictError(BUILTIN)
        await self.repo.delete_item(item_id)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="voice_skip.delete",
            target_table=TARGET_TABLE,
            target_id=item_id,
            changes={"name": item.name, "patterns": item.patterns},
        )

    async def preview(self, data: VoiceSkipPreviewInput) -> VoiceSkipPreview:
        """저장하면 달라지는 곳. 안 읽는 책에서는 다른 항목이 이미 뺀 글자를 빼고 센다 — 소리가 바뀌는 곳만 남게."""
        items = await self.repo.list_items()
        old: list[str] = []
        if data.item_id is not None:
            old = (await self._item(data.item_id)).patterns
        settings = await self.repo.list_settings()
        books = [(right.volume, _label(right)) for right in await self._open_rights()]
        await self.repo.release()
        volumes = [volume for volume, _ in books]

        def compare(corpus: Corpus) -> VoiceSkipPreview:
            patterns = [_pattern_preview(corpus, volumes, pattern) for pattern in data.patterns]
            if any(p.error for p in patterns):
                return VoiceSkipPreview(patterns=patterns, books=[])
            changed = []
            for volume, title in books:
                off = settings.get(volume, set())
                is_skipping = data.item_id in off
                others = [p for i in items if is_skipping and i.id in off and i.id != data.item_id for p in i.patterns]
                before, after = corpus.found(volume, old), corpus.found(volume, data.patterns)
                rest = corpus.found(volume, others)
                added = corpus.without(volume, corpus.without(volume, after, before), rest)
                removed = corpus.without(volume, corpus.without(volume, before, after), rest)
                if not added and not removed:
                    continue
                book = corpus.books[volume]
                changed.append(
                    PreviewBook(
                        volume=volume,
                        title=title,
                        is_skipping=is_skipping,
                        added=len(added),
                        removed=len(removed),
                        added_percent=round(sum(hit.size for hit in added) / max(book.size, 1) * 100),
                        added_examples=_examples(book, added),
                        removed_examples=_examples(book, removed),
                    )
                )
            # 소리가 바로 달라지는 책 먼저, 그다음은 많이 달라지는 책부터
            changed.sort(key=lambda b: (not b.is_skipping, -(b.added + b.removed)))
            return VoiceSkipPreview(patterns=patterns, books=changed)

        return await self.corpus.run(self.client, volumes, compare)


def _pattern_preview(corpus: Corpus, volumes: list[str], pattern: str) -> PatternPreview:
    try:
        hits = corpus.hits(pattern)
    except PatternError as error:
        return PatternPreview(error="invalid" if error.code == "invalid" else "too_broad")
    first = next((volume for volume in volumes if hits[volume]), None)
    return PatternPreview(
        count=sum(len(found) for found in hits.values()),
        example=_snippet(corpus.books[first], hits[first], 0) if first is not None else None,
    )
