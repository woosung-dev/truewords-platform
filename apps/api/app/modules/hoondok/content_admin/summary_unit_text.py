"""docx 경전(참부모경·창조원리) 요약 단위의 원문 추출. 순수 함수이며 I/O 가 없다.

두 책은 python-docx 로 뽑은 글(문단마다 한 줄)을 700/150 으로 자른 청크다. 청크는 앞뒤 공백이 잘려
겹침이 글자 그대로 맞지 않을 때가 있어, 단위 원문은 다음 순서로 만든다.

1. 청크를 가장 긴 글자 그대로의 겹침으로 잇고, 겹침이 없으면 줄바꿈으로 잇는다(`join_exact`).
2. 단위 제목 줄(`1절 …`·`제 1 절 …`)을 찾고, 그 뒤 다음 편·장·절 제목 줄 직전까지 담는다.
3. 참부모경은 줄 첫머리 번호(`1 본문…(053-166, 1972.02.19)`)가 말씀이다. 번호 없는 줄은 앞 말씀에 잇고,
   같은 번호가 다시 나오면(청크 이음새 중복) 하나만 남긴다. 창조원리는 번호가 없어 본문 줄에 1부터 순번을 매긴다.

짧고 문장부호로 끝나지 않는 줄(`Ⅰ. 하나님의 이성성상`, `(1) 정분합작용`)은 소제목으로 남기고 번호를 세지 않는다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass

# 단위 경계가 되는 제목 줄 — 편·장·절(참부모경 "제1편 …"·" 제1장 …"·"  1절 …", 창조원리 "제 1 절 …")
HEADING = re.compile(r"^(?:제\s*\d{1,2}\s*[편장절]|\d{1,2}\s*절)\s+\S")
# 쪽 표시 줄 "p. 25" 와 편 차례 표지 "|차례|"
_PAGE = re.compile(r"^p\.\s*\d+$")
_TOC_MARK = re.compile(r"^\|?\s*차\s*례\s*\|?$")
_NUMBER = re.compile(r"^(\d{1,3}) (?=\S)")
# 소제목 — 짧고 문장으로 끝나지 않는 줄
_SENTENCE_END = ("다.", "요.", "까?", "다?", ".", "?", "!", ")", "”", "'", "’", '"')
_TAIL_PAGE = re.compile(r"\s\d{1,4}$")


@dataclass(frozen=True)
class UnitParagraph:
    """number 가 None 이면 소제목이다."""

    number: int | None
    text: str


# 말씀 끝에 붙은 쪽 표시 "… (038-173, 1971.01.03) p. 25" — 화면처럼 떼고 넣는다
_TAIL_PAGE_MARK = re.compile(r"\s+p\.\s*\d+$")


def _clean(line: str) -> str:
    return _TAIL_PAGE_MARK.sub("", " ".join(line.replace("\xa0", " ").split()))


def _key(text: str) -> str:
    return "".join(text.split())


def join_exact(texts: list[str]) -> str:
    """연속 청크를 가장 긴 글자 그대로의 겹침으로 잇는다. 겹침이 없으면 줄바꿈으로 잇는다."""
    merged = ""
    for text in texts:
        if not merged:
            merged = text
            continue
        cut = 0
        for size in range(min(len(merged), len(text), 400), 0, -1):
            # 짧은 우연한 걹침("p. 26" 끝의 6 뒤에 "6 타락이…")은 줄 첫머리에서 시작할 때만 받는다
            if merged.endswith(text[:size]) and (
                size >= 20 or merged[-size - 1 : -size] in ("\n", "")
            ):
                cut = size
                break
        merged += text[cut:] if cut else "\n" + text
    return merged


def is_heading(line: str) -> bool:
    return bool(HEADING.match(line))


def heading_matches(line: str, title: str) -> bool:
    """제목 줄이 단위 제목으로 끝나는지. 조판 실수로 붙은 끝 쪽 번호("… 1570")는 떼고 본다."""
    if not is_heading(line):
        return False
    body = _key(_TAIL_PAGE.sub("", line))
    return body.endswith(_key(title))


# 소제목 끝 쪽 번호("Ⅰ.피조세계를 창조하신 목적 44")와 로마 숫자 뒤 붙은 글("Ⅰ.만유원력")을 정리한다
_SUB_TAIL_NUMBER = re.compile(r"\s+\d{1,4}$")
_ROMAN_GLUED = re.compile(r"^([ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.)(?=\S)")


def _subheading_text(line: str) -> str:
    """소제목 글. 쪽 번호만 있는 줄("1920")은 빈 문자열이다."""
    if line.isdigit():
        return ""
    return _ROMAN_GLUED.sub(r"\1 ", _SUB_TAIL_NUMBER.sub("", line))


def _add_subheading(result: list["UnitParagraph"], line: str) -> None:
    text = _subheading_text(line)
    last = result[-1] if result else None
    if text and not (last and last.number is None and last.text == text):
        result.append(UnitParagraph(None, text))


def missing_numbers(paragraphs: list["UnitParagraph"]) -> list[int]:
    """1부터 마지막 번호 사이에 원문에 없는 말씀 번호(원문 조판에서 빠진 번호)."""
    present = {p.number for p in paragraphs if p.number is not None}
    return [n for n in range(1, max(present, default=0) + 1) if n not in present]


def _is_subheading(line: str) -> bool:
    return len(line) <= 60 and not line.endswith(_SENTENCE_END)


def unit_paragraphs(texts: list[str], title: str, numbered: bool) -> list[UnitParagraph] | None:
    """단위 제목부터 다음 제목 직전까지의 문단. 제목을 못 찾거나 말씀 번호가 1부터 늘어나지 않으면 None."""
    lines = [_clean(line) for line in join_exact(texts).split("\n")]
    # 편 차례 안의 같은 제목 줄("1절 … 24")은 바로 다음 줄도 제목이라 본문이 비어 걸러진다
    for start, line in enumerate(lines):
        if heading_matches(line, title):
            result = _collect(lines[start + 1 :], numbered)
            if result is not None:
                return result
    return None


def _split_glued(line: str) -> list[str]:
    """청크 이음새에서 두 말씀이 한 줄로 붙은 경우("…입니다. 6 타락이…") 다음 번호에서 나눈다."""
    matched = _NUMBER.match(line)
    if not matched:
        return [line]
    following = re.search(
        rf"(?<=[.?!)”’]) (?={int(matched.group(1)) + 1} \S)", line
    )
    if not following:
        return [line]
    return [line[: following.start()], *_split_glued(line[following.end() :])]


def _collect(lines: list[str], numbered: bool) -> list[UnitParagraph] | None:
    result: list[UnitParagraph] = []
    if numbered:
        lines = [piece for line in lines for piece in _split_glued(line)]
    for line in lines:
        if not line or _PAGE.match(line) or _TOC_MARK.match(line):
            continue
        if is_heading(line):
            break
        last = result[-1] if result else None
        if numbered:
            matched = _NUMBER.match(line)
            if matched:
                number = int(matched.group(1))
                if last and last.number == number:
                    # 청크 이음새에서 같은 말씀이 다시 나왔다 — 긴 쪽을 남긴다
                    if len(line) > len(last.text):
                        result[-1] = UnitParagraph(number, line)
                    continue
                result.append(UnitParagraph(number, line))
            elif last and last.number is not None and not _is_subheading(line):
                if _key(line) not in _key(last.text):
                    result[-1] = UnitParagraph(last.number, f"{last.text} {line}")
            elif _is_subheading(line):
                _add_subheading(result, line)
        else:
            if _is_subheading(line):
                _add_subheading(result, line)
                continue
            if last and last.number is not None and _key(line) in _key(last.text):
                continue
            count = sum(1 for p in result if p.number is not None)
            result.append(UnitParagraph(count + 1, line))
    numbers = [p.number for p in result if p.number is not None]
    # 원문 자체에 번호가 빠진 말씀이 있다(참부모경 3개 절 — 원문 조판). 1부터 늘어나기만 하면 받는다.
    if not numbers or numbers[0] != 1 or any(b <= a for a, b in zip(numbers, numbers[1:])):
        return None
    return result


def paragraph_count(paragraphs: list[UnitParagraph]) -> int:
    """마지막 말씀·문단 번호. 근거 번호 범위의 끝이다."""
    return max((p.number for p in paragraphs if p.number is not None), default=0)


def render(paragraphs: list[UnitParagraph], numbered: bool) -> str:
    """프롬프트에 넣는 원문. 말씀은 원문 번호 그대로, 문단은 [문단 N] 을 앞에 붙인다. 소제목은 【 】."""
    out = []
    for p in paragraphs:
        if p.number is None:
            out.append(f"【{p.text}】")
        elif numbered:
            out.append(p.text)
        else:
            out.append(f"[문단 {p.number}] {p.text}")
    return "\n\n".join(out)


# docx 경전 요약 단위. unit_level 은 volume_sections 의 단계(참부모경 절=3, 창조원리 절=2)다.
# 참부모경 머리말·주요 섭리 실록은 편 번호가 없는 1단계 항목이라 요약 단위에서 뺀다.
DOCX_WORKS: dict[str, dict] = {
    "chambumo": {
        "series": "chambumo_gyeong",
        "volume": "참부모경.docx",
        "toc": "chambumo-toc.json",
        "prefix": "chambumo",
        "unit_level": 3,
        "numbered": True,
        "unnumbered": ("머리말", "참부모님 주요 섭리 실록"),
    },
    "changjo": {
        "series": "changjo_wonri",
        "volume": "창조원리.docx",
        "toc": "changjo-toc.json",
        "prefix": "changjo",
        "unit_level": 2,
        "numbered": False,
    },
}


def unit_chunk_span(sections, index: int) -> tuple[int, int]:
    """단위 section 의 청크 구간 [lo, hi]. 한 칸 앞(겹침)부터 다음 같은·상위 단계 제목 청크까지 읽는다."""
    section = sections[index]
    following = next(
        (s for s in sections[index + 1 :] if s.level <= section.level), None
    )
    hi = following.start_chunk_index if following else section.end_chunk_index + 1
    return max(section.start_chunk_index - 1, 0), max(hi, section.start_chunk_index)


def find_unit_section(sections, path: list[str]) -> int | None:
    """목차 경로(편·장·절 제목)로 단위 section 의 순번을 찾는다. 제목은 공백을 무시하고 비교한다."""
    depth = 0
    for index, section in enumerate(sections):
        if section.level > len(path):
            continue
        if section.level <= depth:
            # 찾던 경로 밖으로 나갔다 — 같은 단계 이하 제목이면 다시 맞춰 본다
            depth = section.level - 1
        if section.level == depth + 1 and _key(section.title) == _key(path[depth]):
            depth += 1
            if depth == len(path):
                return index
    return None
