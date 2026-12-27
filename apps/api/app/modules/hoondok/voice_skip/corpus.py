"""공개한 책 전체에서 낭독 제외 정규식이 잡는 곳을 센다 — 관리자 화면의 개수·예문·달라지는 곳.

책 글은 Qdrant 에서 한 번 받아 프로세스 메모리에 ``TTL`` 동안 둔다(11권 약 690만 자). 정규식마다 찾은 자리도
함께 기억해, 다시 셀 때는 고친 식만 돈다.
[가정] backend 는 uvicorn 단일 워커라 프로세스마다 하나면 된다. 늘어나도 워커마다 따로 셀 뿐 결과는 같다.
"""

from __future__ import annotations

import asyncio
import logging
import re
import time
from collections import OrderedDict
from collections.abc import Callable, Iterable, Sequence
from dataclasses import dataclass, field

import regex

from app.core.config import settings
from app.modules.hoondok.reading.display_text import to_display_text
from app.modules.hoondok.reading.library_series import uses_docx_lines
from app.modules.hoondok.reading.section_view import hidden_starts
from app.modules.hoondok.voice_skip import ranges
from app.modules.qdrant import RawQdrantClient
from app.modules.qdrant.filters import build_filter, field_match

logger = logging.getLogger(__name__)

TTL = 600.0
SCROLL_LIMIT = 1000
# 식 하나가 책 전체에서 쓰는 시간과 찾는 곳의 상한. 가장 많은 "문단 번호"가 9천 곳이다.
PATTERN_BUDGET = 5.0
MAX_HITS = 30_000
CACHED_PATTERNS = 64
SNIPPET_CHARS = 26
_MEANINGFUL = re.compile(r"[^\s.,]")


class PatternError(ValueError):
    """쓸 수 없는 정규식. ``code`` 는 화면이 안내 문장을 고르는 값이다."""

    def __init__(self, code: str) -> None:
        super().__init__(code)
        self.code = code


@dataclass(frozen=True)
class Hit:
    """찾은 한 곳. 두 청크에 걸치면 앞 청크의 자리로 적고 뒤 청크에서 쓴 글자 수를 ``spill`` 에 둔다."""

    chunk: int
    start: int
    end: int
    spill: int = 0

    @property
    def size(self) -> int:
        return self.end - self.start + self.spill


@dataclass(frozen=True)
class Snippet:
    before: str
    skipped: str
    after: str


@dataclass(frozen=True)
class Book:
    chunks: list[str]
    # 청크마다 화면에 보이는 문단 (시작 위치, 문단). 책 안 차례처럼 감춘 문단은 세지 않는다.
    visible: list[list[tuple[int, str]]]

    @classmethod
    def build(cls, volume: str, raw: Sequence[str]) -> Book:
        docx = uses_docx_lines(volume)
        chunks = [to_display_text(raw[i - 1] if i else None, text, docx_lines=docx) for i, text in enumerate(raw)]
        visible = []
        for text in chunks:
            hidden = set(hidden_starts(text))
            visible.append(
                [(offset, part) for offset, part in ranges.paragraphs(text) if part and offset not in hidden]
            )
        return cls(chunks, visible)

    @property
    def size(self) -> int:
        return sum(len(part) for parts in self.visible for _, part in parts)

    def find(self, pattern: str, deadline: float) -> list[Hit]:
        hits: list[Hit] = []
        for index, parts in enumerate(self.visible):
            for offset, part in parts:
                hits.extend(Hit(index, offset + start, offset + end) for start, end in ranges.find(pattern, part))
            if index + 1 < len(self.chunks):
                text = self.chunks[index]
                tail = ranges.last_paragraph(text)
                for start, end in ranges.find_across(pattern, tail, ranges.first_paragraph(self.chunks[index + 1])):
                    hits.append(Hit(index, len(text) - len(tail) + start, len(text), end))
            if len(hits) > MAX_HITS or time.monotonic() > deadline:
                raise PatternError("too_broad")
        return hits

    def snippet(self, hits: Sequence[Hit], at: int) -> Snippet:
        """``hits[at]`` 와 같은 문단의 앞뒤 글. 문단이 통째로 걸리면 어디인지 보이게 이웃 문단을 다음 줄로 붙인다.

        이웃한 다른 찾은 곳 앞에서 끊는다 — 예문에서 칠하지 않은 글자는 그대로 읽는 글자로 보이기 때문이다.
        """
        hit = hits[at]
        text = self.chunks[hit.chunk]
        following = self.chunks[hit.chunk + 1] if hit.chunk + 1 < len(self.chunks) else ""
        skipped = text[hit.start : hit.end]
        before, after = text[: hit.start], text[hit.end :]
        if hit.spill:
            skipped = f"{skipped} {following[: hit.spill]}"
            after = following[hit.spill :]
        same_before, same_after = before.rpartition("\n\n")[2], after.partition("\n\n")[0]
        if same_before.strip() or same_after.strip():
            before, after = same_before, same_after
        elif not before and hit.chunk:
            before = self.chunks[hit.chunk - 1] + "\n\n"
        head = min(SNIPPET_CHARS, self._gap(hits[at - 1], hit)) if at else SNIPPET_CHARS
        tail = min(SNIPPET_CHARS, self._gap(hit, hits[at + 1])) if at + 1 < len(hits) else SNIPPET_CHARS
        shown_before, shown_after = before[max(len(before) - head, 0) :], after[:tail]
        if not shown_before.strip():
            before = shown_before = ""
        if not shown_after.strip():
            after = shown_after = ""
        return Snippet(
            before=("…" if len(before) > head else "") + shown_before.lstrip(" .,").replace("\n\n", "\n"),
            skipped=skipped,
            after=shown_after.replace("\n\n", "\n") + ("…" if len(after) > tail else ""),
        )

    def _gap(self, left: Hit, right: Hit) -> int:
        """두 찾은 곳 사이의 글자 수. 이웃 청크를 넘어 떨어져 있으면 예문에 함께 나오지 않는다."""
        chunk, end = (left.chunk + 1, left.spill) if left.spill else (left.chunk, left.end)
        if right.chunk == chunk:
            return max(right.start - end, 0)
        if right.chunk == chunk + 1:
            return len(self.chunks[chunk]) - end + 2 + right.start
        return SNIPPET_CHARS


def union(groups: Iterable[Iterable[Hit]]) -> list[Hit]:
    """여러 식이 찾은 곳을 합친다. 겹치면 하나로 센다."""
    merged: list[Hit] = []
    for hit in sorted((h for group in groups for h in group), key=lambda h: (h.chunk, h.start, h.end)):
        last = merged[-1] if merged else None
        if last is not None and last.chunk == hit.chunk and hit.start < last.end:
            merged[-1] = Hit(hit.chunk, last.start, max(last.end, hit.end), max(last.spill, hit.spill))
        else:
            merged.append(hit)
    return merged


@dataclass
class Corpus:
    books: dict[str, Book]
    loaded_at: float = field(default_factory=time.monotonic)
    _hits: OrderedDict[str, dict[str, list[Hit]] | PatternError] = field(default_factory=OrderedDict)

    def hits(self, pattern: str) -> dict[str, list[Hit]]:
        """책마다 이 식이 찾은 곳. 쓸 수 없는 식이면 ``PatternError``."""
        found = self._hits.get(pattern)
        if found is None:
            found = self._scan(pattern)
            self._hits[pattern] = found
            if isinstance(found, PatternError):
                logger.warning("낭독 제외 정규식을 셀 수 없습니다 (%s): %r", found.code, pattern)
            if len(self._hits) > CACHED_PATTERNS:
                self._hits.popitem(last=False)
        else:
            self._hits.move_to_end(pattern)
        if isinstance(found, PatternError):
            # 기억해 둔 오류를 다시 던질 때마다 traceback 이 길어지지 않게 비운다.
            raise found.with_traceback(None)
        return found

    def _scan(self, pattern: str) -> dict[str, list[Hit]] | PatternError:
        try:
            ranges.compile_pattern(pattern)
        except regex.error:
            return PatternError("invalid")
        deadline = time.monotonic() + PATTERN_BUDGET
        try:
            return {volume: book.find(pattern, deadline) for volume, book in self.books.items()}
        except PatternError as error:
            return error
        except TimeoutError:
            return PatternError("too_broad")

    def found(self, volume: str, patterns: Iterable[str]) -> list[Hit]:
        """이 책에서 여러 식이 찾은 곳. 쓸 수 없는 식은 건너뛴다.

        저장할 때는 괜찮던 식도 책이 늘면 너무 넓어질 수 있다. 그 식 하나로 화면이 모두 막히면 고칠 수도 없다.
        """
        groups = []
        for pattern in patterns:
            try:
                groups.append(self.hits(pattern)[volume])
            except PatternError:
                continue
        return union(groups)

    def without(self, volume: str, hits: list[Hit], others: list[Hit]) -> list[Hit]:
        """``others`` 가 이미 잡은 글자를 뺀 나머지. 빈칸·쉼표만 남은 것은 버린다."""
        by_chunk: dict[int, list[ranges.Span]] = {}
        for other in others:
            by_chunk.setdefault(other.chunk, []).append((other.start, other.end))
        chunks = self.books[volume].chunks
        left: list[Hit] = []
        for hit in hits:
            for start, end in ranges.subtract([(hit.start, hit.end)], by_chunk.get(hit.chunk, [])):
                if _MEANINGFUL.search(chunks[hit.chunk][start:end]):
                    left.append(Hit(hit.chunk, start, end, hit.spill if end == hit.end else 0))
        return left


class CorpusCache:
    """공개한 책의 글을 한 번만 받아 나눠 쓴다. 책 목록이 바뀌거나 ``TTL`` 이 지나면 다시 받는다."""

    def __init__(self) -> None:
        self._corpus: Corpus | None = None
        # 받기와 세기를 한 번에 하나씩 — 식마다 기억한 자리를 두 스레드가 함께 고치지 않게.
        self._lock = asyncio.Lock()

    async def run[T](self, client: RawQdrantClient, volumes: Sequence[str], work: Callable[[Corpus], T]) -> T:
        """책 글을 준비하고 ``work`` 를 스레드에서 돌린다. 세는 1~2초 동안 다른 요청을 막지 않는다."""
        async with self._lock:
            corpus = self._corpus
            if corpus is None or set(corpus.books) != set(volumes) or time.monotonic() - corpus.loaded_at > TTL:
                raw = {volume: await _texts(client, volume) for volume in volumes}
                books = await asyncio.to_thread(lambda: {v: Book.build(v, texts) for v, texts in raw.items()})
                corpus = self._corpus = Corpus(books)
            return await asyncio.to_thread(work, corpus)


async def _texts(client: RawQdrantClient, volume: str) -> list[str]:
    points = []
    offset: str | int | None = None
    while True:
        batch, offset = await client.scroll(
            settings.collection_name,
            scroll_filter=build_filter(must=[field_match("volume", volume)]),
            with_payload=["text", "chunk_index"],
            limit=SCROLL_LIMIT,
            offset=offset,
        )
        points.extend(batch)
        if offset is None:
            break
    rows = sorted((p.payload or {} for p in points), key=lambda row: row.get("chunk_index", 0))
    return [row.get("text", "") for row in rows]
