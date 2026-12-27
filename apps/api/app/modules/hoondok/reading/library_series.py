"""말씀 서고 저작물(시리즈) 표시 규칙 — 키는 pipeline/metadata.py `_BOOK_SERIES_RULES` 와 같다.

권리 원장(`content_rights.book_series`)에 저장된 키를 화면 제목·권 라벨·정렬로 바꾸는 단일 출처다.
등록되지 않은 키는 키 문자열 자체를 제목으로 쓴다 — 시드가 새 시리즈를 넣어도 500 을 내지 않는다.
"""

import re
from pathlib import Path

from app.modules.pipeline.metadata import (
    COMMEMORATIVE_2020,
    classify_book_series,
    parse_commemorative_2020,
)

# PLAN-HD-007 §2-3 이 등록 범위로 정한 6시리즈 + 2020 기념문집(세트 1장 카드 안에 권들) + 참부모경·창조원리(docx 단권).
# 참어머님 말씀·기타는 이번 범위가 아니다.
BOOK_SERIES_TITLES: dict[str, str] = {
    "father_anthology": "문선명선생 말씀선집",
    "cheonseong_gyeong": "천성경",
    "pyeonghwa_gyeong": "평화경",
    "wonri_gangron": "원리강론",
    "tongil_thought": "통일사상요강",
    "chambumo_autobiography": "평화를 사랑하는 세계인으로",
    COMMEMORATIVE_2020: "2020 기념문집",
    "chambumo_gyeong": "참부모경",
    "changjo_wonri": "창조원리",
}

# 원문 화면에서 docx 줄 단위 표시(display_text ``docx_lines``)를 쓰는 시리즈.
# 다른 docx 권은 기존 표시(형광펜 오프셋)를 바꾸지 않도록 이 두 시리즈로만 좁힌다.
_DOCX_LINE_SERIES = frozenset({"chambumo_gyeong", "changjo_wonri"})


def uses_docx_lines(volume: str) -> bool:
    """이 권의 원문을 docx 줄 단위로 표시하는가 — 참부모경·창조원리 docx 만."""
    return volume.lower().endswith(".docx") and classify_book_series(Path(volume)) in _DOCX_LINE_SERIES


# "말씀선집   001권.pdf" · "말씀선집 56권" 처럼 공백·확장자가 섞여 있어 숫자+권 만 집는다.
_VOLUME_NUMBER = re.compile(r"(\d{1,3})\s*권")
_LABEL_NUMBER = re.compile(r"(\d+)")
_NO_NUMBER = 10**9  # 숫자 없는 라벨은 뒤로 보낸다


def series_title(series: str) -> str:
    """시리즈 키 → 한글 제목. 미등록 키는 키 그대로."""
    return BOOK_SERIES_TITLES.get(series, series)


def volume_label(volume: str, series: str, work_title: str = "") -> str:
    """권 표시명. 말씀선집만 권 번호를 앞 0 없는 숫자로 정규화하고(`"001권.pdf"` → `"1권"`), 나머지는 원장의 표시 제목을 쓴다.

    0 채움(`"001권"`)은 파일명 정렬용 흔적이라 화면에 내보내지 않는다. 순서는 `label_sort_key` 가 숫자로 잡는다.
    """
    if series == "father_anthology":
        matched = _VOLUME_NUMBER.search(volume)
        if matched is not None:
            return f"{int(matched.group(1))}권"
    if series == COMMEMORATIVE_2020:
        # 원장 work_title 은 세트 이름("2020 기념문집")이라 권마다 파일명에서 책 제목만 뗀다.
        parsed = parse_commemorative_2020(volume)
        if parsed is not None:
            return parsed[1]
    return work_title or volume


def volume_sort_key(volume: str, series: str, label: str) -> tuple[int, str]:
    """시리즈 상세의 권 정렬 키. 기념문집은 제목에 번호가 없어 파일명 앞 권 번호(06, 07 … 17)로 줄 세운다."""
    if series == COMMEMORATIVE_2020:
        parsed = parse_commemorative_2020(volume)
        if parsed is not None:
            return (parsed[0], label)
    return label_sort_key(label)


def label_sort_key(label: str) -> tuple[int, str]:
    """권 라벨 정렬 키. 문자열 순서(`"100권" < "1권"`)가 아니라 `"1권" < "10권" < "100권"` 이 되도록 숫자를 먼저 본다."""
    matched = _LABEL_NUMBER.search(label)
    number = int(matched.group(1)) if matched is not None else _NO_NUMBER
    return (number, label)
