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
_NUMBER_HEAD = re.compile(r"^(?:제\d{1,3}[편장절]?|[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+\.?|\d{1,3}[.)])?$")
# 제목 뒤에 붙어도 되는 꼬리 길이 — 쪽 번호("70"), 같은 문단에 붙은 하위 제목 시작.
_TAIL_SLACK = 40
# PDF 추출 찌꺼기 문단. 뜻 있는 글이 아니므로 이것만 남은 조각은 옮기지 않는다.
_JUNK = frozenset({"back", "top", "목차", "차례"})


def _norm(text: str) -> str:
    return _SPACES.sub("", text.replace("﻿", ""))


def _paragraphs(display_text: str) -> Iterable[tuple[int, str]]:
    offset = 0
    for text in display_text.split("\n\n"):
        yield offset, text
        offset += len(text) + 2


def is_junk(paragraph: str) -> bool:
    """PDF 추출 찌꺼기 문단인가 ("back" 처럼 쪽 이동 링크 글자만 남은 것)."""
    return _norm(paragraph).lower() in _JUNK


def heading_offset(display_text: str, titles: Iterable[str]) -> int | None:
    """제목 중 하나로 시작하는 첫 문단의 시작 위치. 못 찾으면 None.

    문단 맨 앞(번호 머리 뒤)에 제목이 올 때만 제목 줄로 본다 — 본문이 제목을 인용하는
    문장("그러므로 창조목적을 완성한…")을 잘못 잡지 않게 한다. 번호 머리 없이 제목만 있는
    문단은 짧을 때만 받는다.
    """
    wanted = [n for n in (_norm(t) for t in titles) if len(n) >= 2]
    if not wanted:
        return None
    for start, text in _paragraphs(display_text):
        flat = _norm(text)
        for title in wanted:
            at = flat.find(title)
            if at < 0 or not _NUMBER_HEAD.match(flat[:at]):
                continue
            # 번호 머리가 있으면 제목과 본문이 한 문단으로 붙어도 받는다("제4절 … 426 복귀섭리연장시대는 …")
            if at > 0 or len(flat) <= len(title) + _TAIL_SLACK:
                return start
    return None


def has_text(display_text: str, end: int) -> bool:
    """앞에서 ``end`` 까지에 찌꺼기 아닌 글이 있는가."""
    return any(
        text.strip() and not is_junk(text)
        for start, text in _paragraphs(display_text)
        if start < end
    )
