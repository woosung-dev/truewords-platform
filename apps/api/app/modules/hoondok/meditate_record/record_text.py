"""지난 훈독 기록을 화면 글로 바꾸는 순수 함수 — 웹 `meditate/text.ts`·`marks.ts` 와 같은 규칙.

밑줄 키("단락순번:시작-끝" 또는 예전 "단락순번-문장순번")의 단락순번은 콘텐츠 `source_paragraphs` 배열의 순번이고,
글자 위치는 그 단락을 문장으로 나눠 공백 한 칸으로 다시 이은 본문 기준이다. 원문이 바뀌어 맞지 않는 키는 버린다.
"""

import re

_LEAD_NUMBER = re.compile(r"^([0-9]+)\s+([\s\S]*)\Z")
_CITATION = re.compile(r"\s*(\([^()]*[0-9]{2}\.[0-9]{1,2}\.[0-9]{1,2}[^()]*\))\s*\Z")
_SENTENCE_BREAK = re.compile(r"(?<=[.?!])\s+")
_RANGE_KEY = re.compile(r"^([0-9]{1,3}):([0-9]{1,5})-([0-9]{1,5})$")
_SENTENCE_KEY = re.compile(r"^([0-9]{1,3})-([0-9]{1,3})$")


def _sentences(raw: str) -> list[str]:
    """웹 splitParagraph — 앞 단락 번호와 끝 강연 출처 괄호를 떼고 문장으로 나눈다."""
    body = raw.strip()
    lead = _LEAD_NUMBER.match(body)
    if lead:
        body = lead.group(2)
    cite = _CITATION.search(body)
    if cite:
        body = body[: cite.start()]
    return [s.strip() for s in _SENTENCE_BREAK.split(body) if s.strip()]


def _parse_mark(verses: list[list[str]], key: str) -> tuple[int, int, int] | None:
    """웹 parseMark — (단락순번, 시작, 끝). 맞지 않으면 None."""
    ranged = _RANGE_KEY.match(key)
    if ranged:
        v, start, end = (int(g) for g in ranged.groups())
        if v >= len(verses):
            return None
        length = len(" ".join(verses[v]))
        start, end = min(start, length), min(end, length)
        return (v, start, end) if end > start else None
    sentence = _SENTENCE_KEY.match(key)
    if sentence:
        v, index = int(sentence.group(1)), int(sentence.group(2))
        if v >= len(verses) or index >= len(verses[v]):
            return None
        start = sum(len(s) + 1 for s in verses[v][:index])
        return v, start, start + len(verses[v][index])
    return None


def marked_texts(paragraphs: list[str], marks: list[str]) -> list[str]:
    """웹 markedTexts — 밑줄 친 원문 글귀(단락·위치 순). 겹치거나 맞닿은 범위는 하나로 합친다."""
    verses = [_sentences(p) for p in paragraphs]
    ranges: dict[int, list[tuple[int, int]]] = {}
    for key in marks:
        mark = _parse_mark(verses, key)
        if mark:
            ranges.setdefault(mark[0], []).append((mark[1], mark[2]))
    out: list[str] = []
    for v in sorted(ranges):
        text = " ".join(verses[v])
        merged: list[list[int]] = []
        for start, end in sorted(ranges[v]):
            if merged and start <= merged[-1][1]:
                merged[-1][1] = max(merged[-1][1], end)
            else:
                merged.append([start, end])
        out.extend(piece for start, end in merged if (piece := text[start:end].strip()))
    return out
