"""AI 훈독 콘텐츠의 원문 절 추출·인용 검증. 순수 함수이며 I/O 가 없다.

천성경은 절 단위 청크 구간 테이블이 없다(volume_sections 는 편·장까지). 그래서 장 구간 청크를
`join_chunks` 로 **먼저 합친 뒤** 본문의 절 제목 줄(`3절 말씀이신 하나님`)을 찾는다. 청크마다 자른 뒤 합치면
겹침 제거가 깨져 같은 말씀이 두 번 나온다. 목차 줄은 끝에 쪽 번호가 붙어 제목 패턴에 걸리지 않는다.
"""

from __future__ import annotations

import re

from app.modules.hoondok.content_admin.evidence_text import evidence_paragraphs, join_chunks
from app.modules.hoondok.content_admin.source_chunks import TAIL_CHUNKS

# 번호가 붙은 말씀 문단(소제목 제외). LLM 입력과 인용 검증은 이것만 쓴다.
NUMBERED = re.compile(r"^\d{1,3} ")
# 다음 절 제목 줄. 목차 줄(끝이 쪽 번호)과 본문 줄바꿈을 피하려고 짧고 숫자로 끝나지 않는 줄만 본다.
_ANY_HEADING = re.compile(r"^[ \t]*\d{1,2}절[ \t]+[^\n.,?!()]{1,40}[^\d\s.,?!()][ \t]*$", re.M)
# 절 끝을 확인하는 가짜 다음 말씀. 다음 절 제목에서 본문을 잘랐을 때만 붙인다.
_END_MARK = "\n999 끝"


def chapter_range(sections, entry: dict) -> tuple[int, int] | None:
    """절이 속한 장의 청크 구간(start, end). 장 제목이 목차와 안 맞으면 편 구간, 그것도 없으면 None.

    sections 는 position 순 VolumeSection(level 1 편, level 2 장, level 3 절)이다. 3단계는 보지 않는다."""

    def norm(value):
        return "".join(str(value).split())

    pyeon = None
    for section in sections:
        if section.level == 1:
            in_pyeon = norm(section.title) == norm(entry["pyeon_title"])
            pyeon = (section.start_chunk_index, section.end_chunk_index) if in_pyeon else pyeon
            if pyeon and not in_pyeon:
                break
        elif section.level == 2 and pyeon and norm(section.title) == norm(entry["jang_title"]):
            return section.start_chunk_index, section.end_chunk_index
    return pyeon


def jeol_window(sections, entry: dict, rows: tuple[dict, ...]) -> tuple[int, int, tuple[int, str] | None] | None:
    """절 원문을 뽑으려고 읽을 청크 [lo, hi] 와 다음 절 제목(마지막 절이면 None). 장 구간을 못 찾으면 None.

    rows 는 entry 가 든 경전 목차 전체(목차 순)다. 장 구간 한 칸 앞부터 꼬리 청크까지 읽는다."""
    span = chapter_range(sections, entry)
    if span is None:
        return None
    position = rows.index(entry)
    following = rows[position + 1] if position + 1 < len(rows) else None
    next_heading = (following["jeol_no"], following["jeol_title"]) if following else None
    return max(span[0] - 1, 0), span[1] + TAIL_CHUNKS - 1, next_heading


def heading_pattern(jeol_no: int, jeol_title: str) -> re.Pattern[str]:
    return re.compile(rf"^[ \t]*{jeol_no}절[ \t]+{re.escape(jeol_title)}[ \t]*$", re.M)


def jeol_paragraphs(
    text: str,
    jeol_no: int,
    jeol_title: str,
    next_heading: tuple[int, str] | None,
    start: int,
    end: int,
) -> list[str] | None:
    """합친 장 텍스트에서 절 말씀 start–end 의 표시 문단(소제목 포함). 제목·끝을 못 찾으면 None."""
    found = heading_pattern(jeol_no, jeol_title).search(text)
    if not found:
        return None
    tail = text[found.end() :]
    # 다음 절 제목에서 자른다 — 정확한 제목을 먼저, 못 찾으면 일반 절 제목 줄
    following = heading_pattern(*next_heading).search(tail) if next_heading else None
    following = following or _ANY_HEADING.search(tail)
    if following:
        tail = tail[: following.start()] + _END_MARK
    return evidence_paragraphs([tail], start, end)


def extract_jeol(
    chunks: list[str],
    jeol_no: int,
    jeol_title: str,
    next_heading: tuple[int, str] | None,
    start: int,
    end: int,
) -> list[str] | None:
    """연속 청크 원본(읽기 순서)에서 절 말씀 범위를 뽑는다.

    번호 말씀이 start..end 로 빠짐없이 한 번씩 이어지지 않으면(제목 누락으로 다음 절까지 넘어감, 원문 결손) None."""
    paragraphs = jeol_paragraphs(join_chunks(chunks), jeol_no, jeol_title, next_heading, start, end)
    if paragraphs is None:
        return None
    numbers = [int(p.split(" ", 1)[0]) for p in numbered(paragraphs)]
    return paragraphs if numbers == list(range(start, end + 1)) else None


def start_chunk(chunks: list[str], jeol_no: int, jeol_title: str, paragraph: str) -> int | None:
    """paragraph(번호 말씀 하나)의 앞부분이 처음 나오는 청크 순번. 절 제목 뒤부터만 찾는다 — 말씀 번호가 절마다
    다시 1부터라 앞 절의 같은 번호 말씀을 잡지 않게. 청크는 겹치므로 공백을 뺀 앞 30자로 찾는다. 못 찾으면 None."""
    head = "".join(paragraph.split())[:30]
    pattern = heading_pattern(jeol_no, jeol_title)
    for begin, text in enumerate(chunks):
        found = pattern.search(text)
        if found is None:
            continue
        texts = [text[found.end() :], *chunks[begin + 1 :]]
        return next(
            (begin + i for i, t in enumerate(texts) if head and head in "".join(t.split())),
            None,
        )
    return None


def numbered(paragraphs: list[str]) -> list[str]:
    return [p for p in paragraphs if NUMBERED.match(p)]


def normalize_quote(text: str) -> str:
    """공백을 지우고 굽은 따옴표를 곧은 따옴표로 맞춘다."""
    return re.sub(r"\s+", "", text).replace("‘", "'").replace("’", "'").replace("“", '"').replace("”", '"')


def quote_matches(sentence: str, paragraphs: list[str]) -> bool:
    """오늘의 문장이 원문 번호 문단 안에 글자 그대로 있는지."""
    needle = normalize_quote(sentence)
    return bool(needle) and needle in normalize_quote("\n".join(numbered(paragraphs)))
