"""원문 구간(페이지) 나누기 — 목차 칸 경계에 맞추고 한 구간을 짧게 둔다.

예전에는 청크 20개씩 고정으로 잘라 한 구간이 25분 안팎이었고, 장 중간에서 구간이 바뀌었다.
지금은 목차의 가장 작은 칸(장이 있으면 장, 없으면 편)을 단위로 삼고, 칸이 길면
`PAGE_MAX_CHUNKS` 이하로 고르게 나눈다(12청크 칸 → 3·3·3·3). 목차가 없는 권은 앞에서부터
`PAGE_MAX_CHUNKS` 씩 자른다. 순수 함수이며 I/O 가 없다.
"""

from __future__ import annotations

import bisect
import math
from dataclasses import dataclass
from collections.abc import Sequence
from typing import Protocol

# 한 구간의 최대 청크 수. 운영 청크 하나가 평균 670자라 3개면 2,000자, 5분 남짓이다.
PAGE_MAX_CHUNKS = 3


class SectionLike(Protocol):
    @property
    def position(self) -> int: ...
    @property
    def level(self) -> int: ...
    @property
    def start_chunk_index(self) -> int: ...
    @property
    def end_chunk_index(self) -> int: ...


@dataclass(frozen=True)
class Page:
    start: int
    """첫 청크 번호(포함)"""
    end: int
    """끝 청크 번호(포함)"""
    part: int
    """같은 칸 안에서 몇 번째 구간인가(1부터)"""
    parts: int
    """그 칸을 나눈 구간 수"""

    @property
    def size(self) -> int:
        return self.end - self.start + 1


def _split(start: int, end: int) -> list[Page]:
    size = end - start + 1
    parts = math.ceil(size / PAGE_MAX_CHUNKS)
    base, extra = divmod(size, parts)
    pages, cursor = [], start
    for index in range(parts):
        length = base + (1 if index < extra else 0)
        pages.append(Page(cursor, cursor + length - 1, index + 1, parts))
        cursor += length
    return pages


def build_pages(total: int, sections: Sequence[SectionLike] = ()) -> list[Page]:
    """권 전체를 구간으로 나눈다. 칸 경계 = 모든 장·편의 시작과 끝 다음 청크."""
    if total <= 0:
        return []
    cuts = {0, total}
    for section in sections:
        for edge in (section.start_chunk_index, section.end_chunk_index + 1):
            if 0 < edge < total:
                cuts.add(edge)
    if not sections:
        # 목차가 없는 권은 칸이 하나뿐이라 "칸 안 몇 번째" 가 뜻이 없다 — 앞에서부터 자른다
        return [
            Page(start, min(start + PAGE_MAX_CHUNKS, total) - 1, 1, 1)
            for start in range(0, total, PAGE_MAX_CHUNKS)
        ]
    edges = sorted(cuts)
    pages: list[Page] = []
    for start, stop in zip(edges, edges[1:], strict=False):
        pages.extend(_split(start, stop - 1))
    return pages


def page_of(pages: Sequence[Page], chunk_index: int) -> int:
    """청크를 품는 구간 번호(1부터). 범위 밖이면 0."""
    if not pages or chunk_index < 0 or chunk_index > pages[-1].end:
        return 0
    return bisect.bisect_right([page.start for page in pages], chunk_index)
