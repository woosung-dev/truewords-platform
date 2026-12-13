"""구간 앞뒤를 목차 제목 줄에 맞추는 표시 범위 계산 (API-HD-016).

청크는 검색용으로 700자씩 잘라 넣은 것이라 목차 제목이 청크 중간에 걸린다. 목차는 청크 단위로만
경계를 기억하므로, 칸의 첫 구간이 앞 칸의 꼬리("back", 앞 절 마지막 문단)로 시작하고 마지막 구간은
다음 칸 제목 바로 앞에서 끊긴다. 여기서는 표시 텍스트(``display_text``)의 문단 경계에서
제목 줄 위치를 찾아 "이 구간에서 보일 범위"만 정한다. 글자는 바꾸지 않는다 — 형광펜 오프셋이
청크 ``display_text`` 기준이기 때문이다. 순수 함수이며 I/O 가 없다.
"""

from __future__ import annotations

import re
from collections.abc import Iterable

_SPACES = re.compile(r"\s+")
# 제목 앞에 와도 되는 번호 머리 — "제1장", "제3절", "제2편", "Ⅰ.", "1.", "1)" (공백은 미리 지운다).
_NUMBER_HEAD = re.compile(r"^(?:제\d{1,3}[편장절]?|\d{1,2}절|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.?|\d{1,3}[.)])?$")
# 제목 뒤에 붙어도 되는 꼬리 길이 — 쪽 번호("70"), 같은 문단에 붙은 하위 제목 시작.
_TAIL_SLACK = 40
# PDF 추출 찌꺼기 문단. 뜻 있는 글이 아니므로 이것만 남은 조각은 옮기지 않는다.
# 참부모경 docx 에는 쪽 이동 링크 글자 "next"·"before" 가 홀로 남아 있다.
_JUNK = frozenset({"back", "top", "next", "before", "목차", "차례", "|차례|"})
# 책 안 차례 줄 — "제1장 참부모란 143", "2. 이상가정과 평화세계 (1995.8.23) 536", "제5편 절대가치와 새로운 질서 709 차례".
# 끝의 쪽 번호로 알아본다. 원리강론 본문 제목("제2장 타락론 70")도 쪽 번호가 붙으므로 홀로 있으면 제목이고,
# 차례 줄이 이웃해 있을 때만 차례로 본다(toc_paragraphs).
_TOC_LINE = re.compile(r"^.{2,80}?\s\d{1,4}(?:\s*차\s*례)?$")
# 구분선만 남은 문단("-----")
_TOC_MARKERS = frozenset({"|차례|", "차례", "제목차례", "목차", "|목차|"})
_RULE = re.compile(r"^[-─━_=~·.]{3,}$")
_CARRIED_TOC = re.compile(r"^(?:\d{1,2}\s*절\s|.*\(\d{4}\.\d{1,2}\.\d{1,2}\)\s*\d{1,4}$)")
_SENTENCE_END = re.compile(r"[.?!。]['’\"”)]?\s\d{1,4}$")
_HEADING_LIKE = re.compile(r"^(?:제\s*\d{1,3}\s*[편장절]|\d{1,2}\s*절\s|\d{1,3}\.\s)")
# 장 제목 줄이 원문 데이터에서 빠진 경우(천성경 PDF) 장 시작으로 받는 줄 — 첫 절, 또는 편 첫머리 차례 표지
_FALLBACK_HEAD = re.compile(r"^(?:1\s*절\s+\S|\|\s*차\s*례\s*\|$)")


def _norm(text: str) -> str:
    return _SPACES.sub("", text.replace("﻿", ""))


def _paragraphs(display_text: str) -> Iterable[tuple[int, str]]:
    offset = 0
    for text in display_text.split("\n\n"):
        yield offset, text
        offset += len(text) + 2


def is_junk(paragraph: str) -> bool:
    """PDF 추출 찌꺼기 문단인가 ("back" 처럼 쪽 이동 링크 글자만 남은 것)."""
    flat = _norm(paragraph).lower()
    return flat in _JUNK or bool(_RULE.match(flat))


def toc_paragraphs(paragraphs: list[str]) -> set[int]:
    """책 안 차례에 속한 문단 번호들.

    차례 줄(제목 + 쪽 번호)이 잇닿은 묶음을 찾아, 묶음이 셋 이상이거나 차례 표지("| 차 례 |", "… 차례")가
    붙었거나 조각 맨 앞(앞 조각에서 이어진 차례)일 때만 감춘다. 원리강론 본문 제목("제2장 타락론 70")처럼
    쪽 번호가 붙은 제목이 한두 줄 이어지는 것은 남긴다. 쪽 번호가 빠진 줄도 앞뒤가 차례 줄이면 함께 감춘다.
    """
    flat = [_SPACES.sub(" ", p).strip() for p in paragraphs]
    marker = [_norm(p) in _TOC_MARKERS for p in flat]
    line = [_is_toc_line(p) for p in flat]
    # 차례 줄 사이에 낀 구분선·쪽 번호 빠진 제목 줄도 묶음에 넣는다.
    # 차례 표지 바로 뒤 장 줄("|차례|" / "제1장 …" / "1절 … 207", 참부모경 편 차례)도 같다.
    for i in range(1, len(flat) - 1):
        between = (line[i - 1] or marker[i - 1]) and line[i + 1]
        if not line[i] and between and (is_junk(flat[i]) or (len(flat[i]) <= 80 and _HEADING_LIKE.match(flat[i]))):
            line[i] = True
    hidden: set[int] = set()
    i = 0
    while i < len(flat):
        if not line[i]:
            i += 1
            continue
        j = i
        while j + 1 < len(flat) and line[j + 1]:
            j += 1
        run = range(i, j + 1)
        flagged = (i > 0 and marker[i - 1]) or (j + 1 < len(flat) and marker[j + 1])
        flagged = flagged or any(_norm(flat[k]).endswith("차례") for k in run)
        # 조각 맨 앞 줄은 앞 조각에서 이어진 차례일 수 있다 — 천성경 "N절 … 쪽"·평화경 "(날짜) 쪽" 꼴만 받는다
        carried = i == 0 and all(_CARRIED_TOC.match(flat[k]) for k in run)
        if len(run) >= 3 or flagged or carried:
            hidden.update(run)
            hidden.update(k for k in (i - 1, j + 1) if 0 <= k < len(flat) and marker[k])
        i = j + 1
    return hidden


def _is_toc_line(text: str) -> bool:
    # 본문 문장 끝에 쪽 번호가 붙은 줄("…되어 버렸다. 295")은 차례가 아니다
    return len(text) <= 80 and bool(_TOC_LINE.match(text)) and not _SENTENCE_END.search(text)


def hidden_starts(display_text: str, *, keep_toc: bool = False) -> list[int]:
    """화면에서 감출 문단의 시작 오프셋 — 책 안 차례 묶음과 찌꺼기·구분선 문단.

    ``keep_toc`` 이면 찌꺼기·구분선만 감춘다(차례만 있는 구간이 빈 화면이 되지 않게).
    """
    paragraphs = list(_paragraphs(display_text))
    toc = set() if keep_toc else toc_paragraphs([text for _, text in paragraphs])
    return [
        start
        for index, (start, text) in enumerate(paragraphs)
        if index in toc or (text.strip() and is_junk(text))
    ]


def shows_text(display_text: str, view_start: int | None, view_end: int | None, hidden: Iterable[int]) -> bool:
    """보일 범위 안에 감추지 않은 글 문단이 하나라도 있는가."""
    skip = set(hidden)
    low, high = view_start or 0, len(display_text) if view_end is None else view_end
    return any(
        text.strip() and low <= start < high and start not in skip
        for start, text in _paragraphs(display_text)
    )


def heading_offset(display_text: str, titles: Iterable[str]) -> int | None:
    """제목 중 하나로 시작하는 첫 문단의 시작 위치. 못 찾으면 None.

    문단 맨 앞(번호 머리 뒤)에 제목이 올 때만 제목 줄로 본다 — 본문이 제목을 인용하는
    문장("그러므로 창조목적을 완성한…")을 잘못 잡지 않게 한다. 번호 머리 없이 제목만 있는
    문단은 짧을 때만 받는다.
    """
    wanted = [n for n in (_norm(t) for t in titles) if len(n) >= 2]
    if not wanted:
        return None
    paragraphs = list(_paragraphs(display_text))
    toc = toc_paragraphs([text for _, text in paragraphs])
    for index, (start, text) in enumerate(paragraphs):
        if index in toc:
            continue
        flat = _norm(text)
        for title in wanted:
            at = flat.find(title)
            if at < 0 or not _NUMBER_HEAD.match(flat[:at]):
                continue
            # 번호 머리가 있으면 제목과 본문이 한 문단으로 붙어도 받는다("제4절 … 426 복귀섭리연장시대는 …")
            if at > 0 or len(flat) <= len(title) + _TAIL_SLACK:
                return start
    # 제목 줄이 데이터에서 빠졌으면 첫 절("1절 …")이나 편 첫머리 차례 표지에서 시작한다
    for index, (start, text) in enumerate(paragraphs):
        flat = _SPACES.sub(" ", text).strip()
        # 편 첫머리 차례 표지는 감추는 차례에 들어도 시작 자리로 쓴다(뒤따르는 차례는 화면에서 감춘다)
        if (index not in toc or _norm(flat) == "|차례|") and _FALLBACK_HEAD.match(flat):
            return start
    return None


def has_text(display_text: str, end: int) -> bool:
    """앞에서 ``end`` 까지에 찌꺼기·차례 아닌 글이 있는가."""
    paragraphs = list(_paragraphs(display_text))
    toc = toc_paragraphs([text for _, text in paragraphs])
    return any(
        text.strip() and not is_junk(text) and index not in toc
        for index, (start, text) in enumerate(paragraphs)
        if start < end
    )
