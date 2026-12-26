"""낭독에서 건너뛸 글자 범위 계산 (API-HD-016 `skip_ranges` · API-HD-045·072 낭독).

원문 화면(흐리게)과 낭독(빼고 읽기)이 이 모듈 하나로 같은 범위를 쓴다. 위치는 모두 청크 ``display_text`` 기준이고
글자는 바꾸지 않는다. 순수 함수이며 I/O 가 없다.

- 정규식은 문단(``"\\n\\n"`` 사이)마다 따로 돈다. 그래서 ``^``·``$`` 는 문단의 처음과 끝이다.
- 소괄호 묶음이 있으면 첫 묶음만 건너뛴다. 그 묶음이 맞지 않은 갈래면 맞은 글자 전체다.
- 청크는 700자쯤에서 잘려 출처 괄호가 두 청크에 걸치기도 한다. 괄호가 열린 채 끝난 청크만 다음 청크와
  이어 보고, 경계를 걸친 것만 더한다. 나머지까지 이으면 이웃한 제목 두 줄이 한 줄로 잡힌다.
- 관리자가 쓴 정규식이라 끝없이 도는 식이 있을 수 있다. 문단 하나마다 ``MATCH_TIMEOUT`` 으로 끊는다(TimeoutError).
"""

from __future__ import annotations

import re
from collections.abc import Iterable, Iterator
from functools import lru_cache

import regex

MATCH_TIMEOUT = 0.2
_OPEN_BRACKET = re.compile(r"[(\[][^()\[\]]*$")

Span = tuple[int, int]


@lru_cache(maxsize=512)
def compile_pattern(pattern: str) -> regex.Pattern[str]:
    """정규식을 읽는다. 문법이 틀리면 ``regex.error``."""
    return regex.compile(pattern)


def paragraphs(text: str) -> Iterator[tuple[int, str]]:
    """(시작 위치, 문단). 빈 문단도 위치를 맞추려고 그대로 낸다."""
    offset = 0
    for paragraph in text.split("\n\n"):
        yield offset, paragraph
        offset += len(paragraph) + 2


def find(pattern: str, text: str) -> list[Span]:
    """문단 하나에서 이 식이 건너뛸 범위. 길이가 0인 것은 뺀다."""
    spans: list[Span] = []
    for match in compile_pattern(pattern).finditer(text, timeout=MATCH_TIMEOUT):
        start, end = match.span(1) if match.re.groups and match.group(1) is not None else match.span()
        if end > start:
            spans.append((start, end))
    return spans


def find_across(pattern: str, tail: str, head: str) -> list[Span]:
    """괄호가 열린 채 잘린 문단을 한 칸 띄어 이었을 때 경계를 걸친 것만. (tail 안 시작, head 안 끝)."""
    if not head or not _OPEN_BRACKET.search(tail):
        return []
    cut = len(tail)
    return [(start, end - cut - 1) for start, end in find(pattern, f"{tail} {head}") if start < cut and end > cut + 1]


def merge(spans: Iterable[Span]) -> list[Span]:
    """겹치는 범위를 하나로. 맞닿기만 한 것은 따로 둔다."""
    merged: list[Span] = []
    for start, end in sorted(spans):
        if merged and start < merged[-1][1]:
            merged[-1] = (merged[-1][0], max(merged[-1][1], end))
        else:
            merged.append((start, end))
    return merged


def last_paragraph(text: str) -> str:
    return text.rsplit("\n\n", 1)[-1]


def first_paragraph(text: str) -> str:
    return text.split("\n\n", 1)[0]


def chunk_spans(patterns: Iterable[str], text: str, *, before: str = "", after: str = "") -> list[Span]:
    """청크 하나에서 건너뛸 범위. ``before``·``after`` 는 앞뒤 청크의 표시 텍스트다(없으면 빈 글)."""
    spans: list[Span] = []
    parts = list(paragraphs(text))
    tail_offset, tail = parts[-1]
    before_tail, after_head = last_paragraph(before), first_paragraph(after)
    for pattern in patterns:
        for offset, paragraph in parts:
            spans.extend((offset + start, offset + end) for start, end in find(pattern, paragraph))
        spans.extend((0, end) for _, end in find_across(pattern, before_tail, parts[0][1]))
        spans.extend((tail_offset + start, len(text)) for start, _ in find_across(pattern, tail, after_head))
    return merge(spans)


def subtract(spans: Iterable[Span], others: Iterable[Span]) -> list[Span]:
    """``spans`` 에서 ``others`` 와 겹치는 글자를 뺀 나머지. 둘 다 ``merge`` 를 거친 순서여야 한다."""
    others = list(others)
    left: list[Span] = []
    for start, end in spans:
        cursor = start
        for other_start, other_end in others:
            if other_end <= cursor or other_start >= end:
                continue
            if other_start > cursor:
                left.append((cursor, other_start))
            cursor = max(cursor, other_end)
        if cursor < end:
            left.append((cursor, end))
    return left


def remove(text: str, spans: Iterable[Span]) -> str:
    """범위의 글자를 지운 글. 범위가 없으면 받은 글 그대로다.

    문장 부호 바로 뒤를 지우면 한 칸을 둔다 — "…입니다.(출처)다음 문장" 이 한 문장으로 붙지 않게.
    """
    kept = ""
    cursor = 0
    for start, end in spans:
        kept += text[cursor:start]
        if kept.endswith((".", "?", "!")):
            kept += " "
        cursor = max(cursor, end)
    return kept + text[cursor:]
