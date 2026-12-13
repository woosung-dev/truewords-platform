"""말씀 서고 장 목차 추출 규칙 (PLAN-HD-007 트랙 D).

Qdrant 본문 청크만으로 저작물별 장·절 경계를 찾는 순수 함수 묶음이다.
DB·네트워크에 닿지 않으므로 고정 표본으로 단위 테스트할 수 있고, I/O 는
``scripts/extract_volume_sections.py`` 가 맡는다. LLM 은 쓰지 않는다.

입력은 항상 ``[(chunk_index, text), ...]`` (오름차순), 출력은 다음 키를 가진 dict 다.

    position, level, title, start_chunk_index, end_chunk_index, spoken_on, place

규칙은 2026-09-23 운영 사본(417,579 청크)에서 실측한 신호를 따른다. 저작물별 근거는
각 규칙 상수의 주석에 있다.
"""

from __future__ import annotations

import re
from dataclasses import dataclass, field

MAX_TITLE_LENGTH = 200
MAX_PLACE_LENGTH = 120
# 헤딩 후보 줄 길이 상한 — 본문이 "제7장 제1절). 그러나 …" 처럼 장·절을 인용하는 사례를 거른다.
MAX_HEADING_LINE = 60

Chunk = tuple[int, str]
Section = dict[str, object]

_SPACES = re.compile(r"\s+")
# 쪽 번호·"차례" 꼬리. 목차(TOC) 줄과 쪽 머리글이 공통으로 달고 있다.
_PAGE_SUFFIX = re.compile(r"(?:\s*차\s*례)?\s*\d{1,4}(?:\s*차\s*례)?$")
_TRAILING_DIGITS = re.compile(r"\d$")
# "창 조 원 리" 처럼 제목 전체를 낱글자로 띄워 조판한 경우에만 붙인다.
# 일부만 걸러내면 "주역이 될 여성" 같은 정상 제목이 뭉개진다.
_SPACED_HANGUL = re.compile(r"^(?:[가-힣]\s){2,}[가-힣]$")
_KOREAN_DATE = re.compile(r"((?:19|20)\d{2})년\s*(\d{1,2})월\s*(\d{1,2})일")


def normalize_line(raw: str) -> str:
    """BOM·연속 공백을 정리한 한 줄."""
    return _SPACES.sub(" ", raw.replace("﻿", "")).strip()


def clean_title(raw: str) -> str:
    """제목 정규화 — 공백 축약, 낱글자 띄어쓰기 복원, 길이 제한."""
    title = _SPACES.sub(" ", raw.replace("﻿", "")).strip(" .·:\t")
    for matched in _SPACED_HANGUL.finditer(title):
        title = title.replace(matched.group(0), matched.group(0).replace(" ", ""))
    return title[:MAX_TITLE_LENGTH]


def normalize_spoken_on(text: str) -> str | None:
    """"1956년 4월 8일" → "1956-04-08". 못 읽으면 None."""
    matched = _KOREAN_DATE.search(text)
    if matched is None:
        return None
    year, month, day = (int(g) for g in matched.groups())
    if not (1 <= month <= 12 and 1 <= day <= 31):
        return None
    return f"{year:04d}-{month:02d}-{day:02d}"


# --- 헤딩 규칙 기반 저작물 -------------------------------------------------


@dataclass(frozen=True)
class HeadingRule:
    """한 레벨의 헤딩 규칙.

    Attributes:
        level: 1 편·장, 2 장·절·설교, 3 소제목·절·Ⅰ.
        pattern: ``num``(선택)·``title`` 그룹을 갖는 정규식.
        allow_page_suffix: True 면 꼬리 쪽 번호를 떼고 받아들인다(본문 헤딩에도
            쪽 번호가 붙는 원리강론·평화경). False 면 숫자로 끝나는 줄을 목차로 보고 버린다.
        confirm_next: 다음 비어 있지 않은 줄이 이 패턴과 맞아야 헤딩으로 인정한다
            (평화경 설교 제목의 "날 짜 :" 확인). 규칙에 날짜 그룹이 잡히면 생략된다.
    """

    level: int
    pattern: re.Pattern[str]
    allow_page_suffix: bool = False
    confirm_next: re.Pattern[str] | None = None
    # 이 패턴과 맞는 줄은 헤딩이 아니다(본문 문장·출처 표기·날짜 줄 등)
    reject: re.Pattern[str] | None = None
    # True 면 번호가 직전 번호 + 1 일 때만 받는다(확인 줄이 없는 헤딩의 오검출 방지)
    sequential_only: bool = False


@dataclass(frozen=True)
class SeriesRule:
    """저작물 하나의 추출 규칙."""

    headings: tuple[HeadingRule, ...] = ()
    # 이 레벨의 첫 본문 헤딩이 나오는 청크부터 훑는다(앞머리 전체 목차 회피). None 이면 0 부터.
    body_start_level: int | None = None
    # 헤딩 후보 줄 길이 상한. 본문이 장·절을 인용하는 저작물은 더 좁힌다.
    max_line: int = MAX_HEADING_LINE
    speeches: bool = False  # 말씀선집 전용 경로
    toc_guided: bool = False  # 책 앞 차례를 읽어 본문에서 찾는 경로(2020 기념문집)
    toc_listed: bool = False  # 편·장·절 헤딩 중 차례에 실린 것만 받는 경로(참부모경)
    extras: dict[str, object] = field(default_factory=dict)


_ROMAN = {"Ⅰ": 1, "Ⅱ": 2, "Ⅲ": 3, "Ⅳ": 4, "Ⅴ": 5, "Ⅵ": 6, "Ⅶ": 7, "Ⅷ": 8, "Ⅸ": 9, "Ⅹ": 10}


def _number(raw: str) -> int:
    """"12" · "Ⅳ" → 12 · 4."""
    return int(raw) if raw.isdigit() else _ROMAN.get(raw, 0)


# 평화경 소제목이 아닌 짧은 줄 — 출처 표기, 날짜·장소 줄, 문장 끝, 서명, 구분선, 번호 머리
_PEACE_NOT_SUBTITLE = re.compile(
    r"\(평화경\s*p\.|^(?:날\s*짜|장\s*소|행\s*사)\s*[:：]|[.?!。,\"”’)]$|(?:19|20)\d{2}\s*년|드림$"
    r"|^[-─_=]{3,}$|^\d{1,2}\.\s|^제\s*\d+\s*편|^차\s*례$|^끝$|^(?:찾아보기|Index)$"
    r"|^[가-힣](?:\s?[가-힣]){0,3}\s*[:：]"
)
# 소제목 다음 줄은 본문 문단이다 — 시 행처럼 짧은 줄이 이어지면 소제목이 아니다
_BODY_PARAGRAPH = re.compile(r"^.{61,}")

_DATE_TAIL = r"(?:\s*\((?P<y>\d{4})\.\s*(?P<m>\d{1,2})\.\s*(?P<d>\d{1,2})\)\s*)?"

SERIES_RULES: dict[str, SeriesRule] = {
    # 천성경: 앞머리 차례 줄은 모두 쪽 번호로 끝나고 본문 헤딩은 끝나지 않는다.
    "cheonseong_gyeong": SeriesRule(
        headings=(
            HeadingRule(1, re.compile(r"^제\s*(?P<num>\d+)\s*편\s+(?P<title>.+)$")),
            HeadingRule(2, re.compile(r"^제\s*(?P<num>\d+)\s*장\s+(?P<title>.+)$")),
            # 절: "1절 참부모는 누구인가". 앞머리 차례의 절 줄은 쪽 번호로 끝나 걸러진다.
            HeadingRule(3, re.compile(r"^(?P<num>\d{1,2})\s*절\s+(?P<title>.+)$")),
        )
    ),
    # 평화경: 편 헤딩은 본문에서도 "제2편 … 200 차례" 꼴 쪽 머리글로만 나온다.
    # 그래서 편은 꼬리를 떼고 받고, 스캔 시작점은 첫 설교 제목이 나오는 청크로 잡는다.
    "pyeonghwa_gyeong": SeriesRule(
        headings=(
            HeadingRule(
                1,
                re.compile(r"^제\s*(?P<num>\d+)\s*편\s+(?P<title>.+)$"),
                allow_page_suffix=True,
            ),
            HeadingRule(
                2,
                re.compile(r"^(?P<num>\d{1,2})\.\s+(?P<title>.+?)" + _DATE_TAIL + r"$"),
                confirm_next=re.compile(r"^날\s*짜\s*[:：]"),
            ),
            # 날짜 줄이 없는 말씀("14. 천국을 여는 문 참가정") — 바로 다음 번호일 때만 받는다
            HeadingRule(
                2,
                re.compile(r"^(?P<num>\d{1,2})\.\s+(?P<title>[^.?!]{2,40})$"),
                sequential_only=True,
            ),
            # 말씀 안 장("제1장 가정은 천국의 중심 모형", 14번 말씀)도 소제목 단계로 받는다
            HeadingRule(3, re.compile(r"^제\s*(?P<num>\d+)\s*장\s+(?P<title>.+)$")),
            # 소제목: 번호 없는 짧은 줄 + 다음 줄이 본문 문단. 본문 문단은 출처 "(평화경 p. …)" 로 끝나고,
            # 날짜·장소 줄·서명·책 끝 발행 정보는 따로 거른다.
            HeadingRule(
                3,
                re.compile(r"^(?P<title>.{3,60})$"),
                confirm_next=_BODY_PARAGRAPH,
                reject=_PEACE_NOT_SUBTITLE,
            ),
        ),
        body_start_level=2,
    ),
    # 원리강론: 전편·후편에서 장 번호가 1 로 되돌아간다. 본문 헤딩에도 쪽 번호가 붙는다.
    "wonri_gangron": SeriesRule(
        headings=(
            HeadingRule(
                1,
                re.compile(r"^제\s*(?P<num>\d+)\s*장\s*(?P<title>.*)$"),
                allow_page_suffix=True,
            ),
            HeadingRule(
                2,
                re.compile(r"^제\s*(?P<num>\d+)\s*절\s*(?P<title>.*)$"),
                allow_page_suffix=True,
            ),
            # 절 아래(절이 없으면 장 아래) "Ⅰ. 하나님의 이성성상" — 쪽 번호가 붙기도 한다
            HeadingRule(
                3,
                re.compile(r"^(?P<num>[ⅠⅡⅢⅣⅤⅥⅦⅧⅨⅩ]+)\s*\.\s*(?P<title>.+)$"),
                allow_page_suffix=True,
            ),
        ),
        max_line=40,
    ),
    # 통일사상요강: 장만 있고 절은 한자 번호(一·二)라 잡지 않는다 — 장 11 개가 정상이다.
    "tongil_thought": SeriesRule(
        headings=(
            HeadingRule(
                1,
                re.compile(r"^제\s*(?P<num>\d+)\s*장\s*(?P<title>.*)$"),
                allow_page_suffix=True,
            ),
            HeadingRule(
                2,
                re.compile(r"^제\s*(?P<num>\d+)\s*절\s*(?P<title>.*)$"),
                allow_page_suffix=True,
            ),
        ),
        max_line=40,
    ),
    # 자서전: "1장. 밥이 사랑이다" 장 헤딩 + 홑따옴표로 감싼 소제목 줄.
    "chambumo_autobiography": SeriesRule(
        headings=(
            HeadingRule(1, re.compile(r"^(?P<num>\d{1,2})\s*장\s*[.·]\s*(?P<title>.+)$")),
            HeadingRule(2, re.compile(r"^[‘“](?P<title>.{3,60})[’”]$")),
        )
    ),
    "father_anthology": SeriesRule(speeches=True),
    # 2020 기념문집: 권마다 장 체계가 다르다(제1부/1장/1., 제1장/1/1), 1편/1장/1., 001 휘호 …).
    # 그래서 헤딩 정규식 대신 책 앞 차례를 읽고, 차례에 있는 제목만 본문에서 순서대로 찾는다.
    "commemorative_2020": SeriesRule(toc_guided=True),
    # 참부모경: 천성경처럼 편 › 장 › 절이지만, 편마다 본문 앞에 그 편 차례("|차례|")가 다시 실리고
    # 차례의 장 줄은 쪽 번호가 없어 천성경 규칙으로는 차례 장이 본문 장으로 잡힌다. 그래서 차례 묶음을
    # 따로 걸러 내고, 차례에 실린 제목만 본문에서 받는다(extract_toc_listed).
    "chambumo_gyeong": SeriesRule(toc_listed=True),
}

# 창조원리: 원리강론 전편 제1장과 같은 본문·조판("제 1 장 창 조 원 리" › "제 1 절 …" › "Ⅰ. …").
# NBSP 는 normalize_line 이 공백으로 줄이므로 원리강론 규칙을 그대로 쓴다.
SERIES_RULES["changjo_wonri"] = SERIES_RULES["wonri_gangron"]


def extract_sections(series: str, chunks: list[Chunk]) -> list[Section]:
    """저작물 키와 청크 목록으로 장 목차를 만든다. 규칙이 없거나 신호가 없으면 빈 목록."""
    rule = SERIES_RULES.get(series)
    if rule is None or not chunks:
        return []
    ordered = sorted(chunks, key=lambda item: item[0])
    if rule.speeches:
        return extract_father_anthology(ordered)
    if rule.toc_guided:
        return extract_toc_guided(ordered)
    if rule.toc_listed:
        return extract_toc_listed(ordered)
    return _extract_by_headings(ordered, rule)


# --- 공통 헤딩 엔진 -------------------------------------------------------


def _lines(text: str) -> list[str]:
    return [normalize_line(line) for line in text.split("\n")]


def _match_rule(
    heading: HeadingRule, line: str, following: list[str]
) -> tuple[int | None, str, str | None] | None:
    """(번호, 제목, spoken_on) 또는 None. 목차 줄·확인 실패는 None."""
    matched = heading.pattern.match(line)
    if matched is None:
        return None
    if heading.reject is not None and heading.reject.search(line):
        return None
    groups = matched.groupdict()
    title = groups.get("title") or ""
    spoken_on: str | None = None
    if groups.get("y"):
        spoken_on = f"{int(groups['y']):04d}-{int(groups['m']):02d}-{int(groups['d']):02d}"
    if heading.allow_page_suffix:
        title = _PAGE_SUFFIX.sub("", title)
    elif _TRAILING_DIGITS.search(line):
        return None  # 쪽 번호로 끝나는 줄 = 차례
    if heading.confirm_next is not None and spoken_on is None:
        nxt = next((item for item in following if item), "")
        if heading.confirm_next.match(nxt) is None:
            return None
    title = clean_title(title)
    if not title:
        return None
    number = _number(groups["num"]) if groups.get("num") else None
    return number, title, spoken_on


def _accepts(number: int | None, title: str, last_number: int, last_title: str) -> bool:
    """번호가 있으면 증가(또는 1 로 재시작)만, 없으면 직전 제목과 다를 때만 받는다.

    같은 헤딩이 이웃 청크에 겹쳐 실리는 PDF 추출 특성 때문에 중복 제거가 필요하다.
    """
    if number is None:
        return title != last_title
    if number > last_number:
        return True
    return number == 1 and last_number >= 2


def _body_start(chunks: list[Chunk], rule: SeriesRule) -> int:
    if rule.body_start_level is None:
        return chunks[0][0]
    target = next(h for h in rule.headings if h.level == rule.body_start_level)
    for index, (chunk_index, text) in enumerate(chunks):
        lines = _lines(text)
        for position, line in enumerate(lines):
            if len(line) > rule.max_line:
                continue
            if _match_rule(target, line, lines[position + 1 :]) is not None:
                return chunk_index
        del index
    return chunks[0][0]


def _extract_by_headings(chunks: list[Chunk], rule: SeriesRule) -> list[Section]:
    start_from = _body_start(chunks, rule)
    last_number = {heading.level: 0 for heading in rule.headings}
    last_title = {heading.level: "" for heading in rule.headings}
    found: list[tuple[int, int, str, str | None]] = []  # (chunk, level, title, spoken_on)

    for chunk_index, text in chunks:
        if chunk_index < start_from:
            continue
        lines = _lines(text)
        for position, line in enumerate(lines):
            if not line or len(line) > rule.max_line:
                continue
            for heading in rule.headings:
                parsed = _match_rule(heading, line, lines[position + 1 :])
                if parsed is None:
                    continue
                number, title, spoken_on = parsed
                last = last_number[heading.level]
                if heading.sequential_only and number != last + 1:
                    continue
                if not _accepts(number, title, last, last_title[heading.level]):
                    break
                last_number[heading.level] = number or 0
                last_title[heading.level] = title
                for deeper in rule.headings:
                    if deeper.level > heading.level:
                        last_number[deeper.level] = 0
                        last_title[deeper.level] = ""
                found.append((chunk_index, heading.level, title, spoken_on))
                break

    return _to_sections(found, chunks[-1][0])


def _to_sections(
    found: list[tuple[int, int, str, str | None]], last_chunk: int
) -> list[Section]:
    """헤딩 목록 → 구간. 끝은 같은 레벨 이상의 다음 헤딩 직전까지."""
    sections: list[Section] = []
    for index, (chunk_index, level, title, spoken_on) in enumerate(found):
        end = last_chunk
        for later_chunk, later_level, _, _ in found[index + 1 :]:
            if later_level <= level:
                end = later_chunk - 1
                break
        sections.append(
            {
                "position": index + 1,
                "level": level,
                "title": title,
                "start_chunk_index": chunk_index,
                "end_chunk_index": max(chunk_index, end),
                "spoken_on": spoken_on,
                "place": None,
            }
        )
    return sections


# --- 말씀선집 (설교 경계) --------------------------------------------------

# 설교 번호 줄. "01)" · "12)" 처럼 홀로 선다 — 20 권 표본에서 가장 정확한 경계 신호였다.
_SPEECH_ORDINAL = re.compile(r"^(\d{1,3})\)$")
# 설교 끝 서명. "1956년 4월 8일(日), 전 본부교회."
_SIGNATURE = re.compile(r"^((?:19|20)\d{2})년\s*(\d{1,2})월\s*(\d{1,2})일(?P<rest>.*)$")
# 쪽 머리글. "10   승리하는 하나님의 정병이 되자"
_PAGE_HEADER = re.compile(r"^\d{1,3}\s{2,}(?P<title>.{4,60})$")
# 앞머리 차례의 점선. "머리말 …………… 3"
_DOT_LEADER = re.compile(r"[…·.]{5,}")
_FRONT_MATTER_SCAN = 15
# 두 신호가 같은 설교를 가리킬 때 합치는 간격(청크). 표본에서 기도 끝 서명과 번호 줄이
# 최대 3 청크 떨어져 나타났다.
_MERGE_GAP = 4


def extract_father_anthology(chunks: list[Chunk]) -> list[Section]:
    """말씀선집 한 권 → 설교 단위 level 1 구간.

    경계는 설교 번호 줄과 날짜 서명(서명이 있는 청크에서 설교가 끝난다)을 합친다.
    둘 다 없으면 쪽 머리글 제목이 바뀌는 지점을 쓰고, 그것도 없으면 빈 목록이다.
    """
    start_from = _front_matter_end(chunks)
    ordinals: list[int] = []
    signatures: list[tuple[int, str]] = []
    headers: list[tuple[int, str]] = []
    last_ordinal = 0

    for chunk_index, text in chunks:
        if chunk_index < start_from:
            continue
        for raw in text.split("\n"):
            # 쪽 머리글은 "번호 + 넓은 공백 + 제목" 조판이라 공백을 줄이기 전에 본다.
            header = _PAGE_HEADER.match(raw.replace("\ufeff", "").strip())
            if header is not None:
                title = clean_title(header.group("title"))
                if title and (not headers or headers[-1][1] != title):
                    headers.append((chunk_index, title))
                continue
            line = normalize_line(raw)
            if not line:
                continue
            matched = _SPEECH_ORDINAL.match(line)
            if matched is not None and int(matched.group(1)) > last_ordinal:
                last_ordinal = int(matched.group(1))
                ordinals.append(chunk_index)
                continue
            if _SIGNATURE.match(line) is not None:
                if not signatures or signatures[-1][1] != line:
                    signatures.append((chunk_index, line))

    starts = _speech_starts(start_from, ordinals, signatures, headers)
    if not starts:
        return []

    last_chunk = chunks[-1][0]
    text_by_chunk = dict(chunks)
    sections: list[Section] = []
    for index, start in enumerate(starts):
        end = starts[index + 1] - 1 if index + 1 < len(starts) else last_chunk
        end = max(start, end)
        title = _speech_title(start, end, headers, text_by_chunk, index)
        spoken_on, place = _signature_of(start, end, signatures)
        sections.append(
            {
                "position": index + 1,
                "level": 1,
                "title": title,
                "start_chunk_index": start,
                "end_chunk_index": end,
                "spoken_on": spoken_on,
                "place": place,
            }
        )
    return sections


def _front_matter_end(chunks: list[Chunk]) -> int:
    """머리말·차례 청크 다음 청크. 신호가 없으면 첫 청크."""
    start = chunks[0][0]
    for chunk_index, text in chunks:
        if chunk_index - start >= _FRONT_MATTER_SCAN:
            break
        if _DOT_LEADER.search(text) or "차 례" in text or "차    례" in text:
            start = chunk_index + 1
    return start


def _speech_starts(
    body_start: int,
    ordinals: list[int],
    signatures: list[tuple[int, str]],
    headers: list[tuple[int, str]],
) -> list[int]:
    if not ordinals and not signatures:
        return sorted({chunk for chunk, _ in headers}) if len(headers) >= 2 else []
    candidates = set(ordinals)
    candidates.update(chunk + 1 for chunk, _ in signatures[:-1])
    candidates.add(body_start)
    merged: list[int] = []
    for candidate in sorted(candidates):
        if not merged or candidate - merged[-1] > _MERGE_GAP:
            merged.append(candidate)
    return merged


def _speech_title(
    start: int,
    end: int,
    headers: list[tuple[int, str]],
    text_by_chunk: dict[int, str],
    index: int,
) -> str:
    for chunk_index, title in headers:
        if start <= chunk_index <= end:
            return title
    # 첫 청크의 첫 의미 있는 줄. 쪽 번호·번호 줄은 제목이 아니다.
    for line in _lines(text_by_chunk.get(start, "")):
        candidate = clean_title(line)
        if len(candidate) >= 4 and not candidate.isdigit() and len(line) <= MAX_HEADING_LINE:
            return candidate
    return f"설교 {index + 1}"


def _signature_of(
    start: int, end: int, signatures: list[tuple[int, str]]
) -> tuple[str | None, str | None]:
    """구간 안 마지막 서명에서 (spoken_on, place)."""
    chosen: str | None = None
    for chunk_index, line in signatures:
        if start <= chunk_index <= end:
            chosen = line
    if chosen is None:
        return None, None
    matched = _SIGNATURE.match(chosen)
    if matched is None:
        return None, None
    spoken_on = normalize_spoken_on(chosen)
    rest = matched.group("rest")
    place = rest.split(",", 1)[1] if "," in rest else ""
    place = clean_title(place)[:MAX_PLACE_LENGTH]
    return spoken_on, place or None


# --- 차례 안내형 (2020 기념문집) --------------------------------------------
#
# 기념문집 18권은 권마다 장 체계가 다르지만, 모두 책 앞에 "차례" 가 있고 차례 줄은 쪽 번호로 끝난다.
#   "제1부 참된 자녀교육의 기준"            (부·편·장 — 쪽 번호 없음)
#   "1장 참부모님의 교육철학 _ 8"            (큰 묶음 — "_ 쪽")
#   "1. 교육목표 • 11" · "001 효정 • 24"     (작은 묶음 — "• 쪽")
# 본문 제목은 같은 글이 번호와 제목 줄로 갈라져 나온다("1장" / "●" / "참부모님의 교육철학",
# "제1장" / "신종족메시아의" / "섭리와 사명", 휘호집은 "효정" / "007" 처럼 번호가 뒤에 온다).
# 그래서 차례 항목을 먼저 읽고, 본문에서 연속한 몇 줄을 공백 없이 이어 붙인 글이 "번호+제목"
# (또는 "제목+번호") 과 똑같은 곳만 제목으로 받는다. 쪽 머리글("제1부 참된 자녀교육의 기준 65")은
# 쪽 번호가 붙어 같지 않으므로 걸러진다. 차례에 없는 제목은 만들지 않는다 — 틀린 제목보다
# "구간 N" 폴백이 낫다.

_TOC_TITLE = re.compile(r"^차\s*례$")
_TOC_END = re.compile(r"^일\s*러\s*두\s*기$")
_TOC_PAGE_REF = re.compile(r"\s*(?P<mark>[_•])\s*(?P<page>\d{1,4})$")
_TOC_ENTRY = re.compile(
    r"^(?P<marker>제\s*\d{1,2}\s*[부편장]|\d{1,2}\s*[부편장절]|\d{1,3}\s*[.)]|\d{1,3}|Prologue|Epilogue)"
    r"(?:\s*\|\s*|\s+)(?P<title>\S.*?)$"
)
_TOC_PART_MARKER = re.compile(r"[부편장]$|^(?:Prologue|Epilogue)$")
_MARKER_DIGITS = re.compile(r"\d+")
_KEY_DROP = re.compile(r"[\s●|\x00-\x1f\x7f]")
_CONTROL = re.compile(r"[\x00-\x08\x0b-\x1f\x7f]")  # PDF 차례에 섞인 조판 제어 문자(\x07 등)
# 차례는 책 앞 이 범위 안에서만 찾는다(가장 긴 기도집 차례도 20 청크 안에 끝난다).
_TOC_SCAN_CHUNKS = 40
# 본문 제목이 갈라져 나오는 최대 줄 수 ("제1장" / "신종족메시아의" / "섭리와 사명")
_TOC_WINDOW_LINES = 4
# 차례 항목 중 본문에서 찾은 비율이 이보다 낮으면 규칙이 맞지 않는 책으로 보고 버린다.
_TOC_MIN_COVERAGE = 0.5
_KIND_ORDER = ("part", "chapter", "item")
_LINE_NUMBER = re.compile(r"^(?:(?P<rest>.*\S)\s+)?(?P<num>\d{1,3})$")


@dataclass(frozen=True)
class TocEntry:
    """책 앞 차례의 항목 하나."""

    kind: str  # part · chapter · item
    marker: str
    title: str


def _key(text: str) -> str:
    """비교용 글 — 공백·장식(●, |)을 모두 지운다."""
    return _KEY_DROP.sub("", text)


def _line_stream(chunks: list[Chunk]) -> list[tuple[int, str]]:
    """(chunk_index, 줄) 목록. 청크 겹침(앞 청크 꼬리 = 다음 청크 머리)은 한 번만 남긴다.

    겹친 줄은 뒤 청크 것으로 본다 — 앞 청크 꼬리에 걸린 제목은 다음 청크부터 본문이 이어지므로
    다음 청크를 시작으로 잡아야 읽기 화면이 제목 다음 글부터 연다.
    """
    stream: list[tuple[int, str]] = []
    previous: list[str] = []
    for chunk_index, text in chunks:
        lines = [line for line in _lines(text) if line]
        overlap = _overlap_size(previous, lines)
        for position in range(len(stream) - overlap, len(stream)):
            stream[position] = (chunk_index, stream[position][1])
        stream.extend((chunk_index, line) for line in lines[overlap:])
        previous = lines
    return stream


def _overlap_size(previous: list[str], lines: list[str]) -> int:
    """앞 청크 꼬리와 같은 이 청크 머리 줄 수. 머리 첫 줄은 줄 중간에서 잘린 조각일 수 있다."""
    for size in range(min(len(previous), len(lines)), 0, -1):
        tail = previous[-size:]
        head = lines[:size]
        if tail[1:] == head[1:] and tail[0].endswith(head[0]):
            return size
    return 0


def parse_toc(lines: list[str]) -> list[TocEntry]:
    """차례 줄들 → 항목 목록. 두 줄로 꺾인 항목("028 … 것은" / "3억6천만쌍 … • 73")은 잇는다."""
    entries: list[TocEntry] = []
    pending: tuple[str, str] | None = None
    for line in lines:
        page_ref = _TOC_PAGE_REF.search(line)
        body = line[: page_ref.start()] if page_ref else line
        matched = _TOC_ENTRY.match(body)
        if matched is None:
            if pending is not None and page_ref is not None:
                marker, head = pending
                entries.append(_toc_entry(marker, f"{head} {body}", page_ref.group("mark")))
            pending = None
            continue
        pending = None
        marker = _SPACES.sub("", matched.group("marker"))
        title = matched.group("title").strip()
        if page_ref is not None:
            entries.append(_toc_entry(marker, title, page_ref.group("mark")))
        elif _TOC_PART_MARKER.search(marker):
            entries.append(TocEntry("part", marker, title))
        else:
            pending = (marker, title)  # 다음 줄에서 쪽 번호로 끝나야 항목이 된다
    return [entry for entry in entries if _key(entry.title)]


def _toc_entry(marker: str, title: str, mark: str) -> TocEntry:
    if marker in ("Prologue", "Epilogue"):
        return TocEntry("part", marker, title.strip())
    return TocEntry("chapter" if mark == "_" else "item", marker, title.strip())


def _toc_region(stream: list[tuple[int, str]]) -> tuple[list[str], int]:
    """(차례 줄들, 본문 시작 위치). 차례가 없으면 ([], 0)."""
    if not stream:
        return [], 0
    first_chunk = stream[0][0]
    start = next(
        (
            position
            for position, (chunk_index, line) in enumerate(stream)
            if chunk_index - first_chunk < _TOC_SCAN_CHUNKS and _TOC_TITLE.match(line)
        ),
        None,
    )
    if start is None:
        return [], 0
    last_ref = start  # 마지막 쪽 번호 줄 — 차례는 여기서 끝난다(뒤따르는 표지·쪽 번호는 버린다)
    for position in range(start + 1, len(stream)):
        chunk_index, line = stream[position]
        if _TOC_END.match(line) or chunk_index - first_chunk >= _TOC_SCAN_CHUNKS:
            break
        # 쪽 번호 줄이 끊긴 뒤 한 청크가 넘으면 차례가 끝난 것이다
        if chunk_index > stream[last_ref][0] + 1:
            break
        if _TOC_PAGE_REF.search(line):
            last_ref = position
    return [line for _, line in stream[start + 1 : last_ref + 1]], last_ref + 1


def _targets(entry: TocEntry) -> set[str]:
    """본문에서 이 항목으로 볼 이어 붙인 글들 — 번호 표기는 차례와 달라도 된다("1." → "1")."""
    title = _key(entry.title)
    markers = {entry.marker}
    digits = _MARKER_DIGITS.search(entry.marker)
    if digits is not None:
        markers.update({digits.group(0), str(int(digits.group(0)))})
    targets = {marker + title for marker in markers}
    targets.update(title + marker for marker in markers)
    if digits is not None:
        # 휘호집은 긴 제목 중간 줄에 번호가 홀로 끼기도 한다("참하나님을 … 것은 028" / "3억6천만쌍 …")
        targets.add(_numbered_key(int(digits.group(0)), title))
    return targets


def _numbered_key(number: int, rest: str) -> str:
    """번호 줄 하나를 뺀 나머지 글 + 번호. 번호가 어느 줄에 끼었는지와 상관없이 같은 키가 된다."""
    return f"#{number}#{rest}"


def _window_index(stream: list[tuple[int, str]], start: int, longest: int) -> dict[str, list[int]]:
    """본문 각 위치에서 이어 붙인 1~N 줄 글 → 위치 목록."""
    index: dict[str, list[int]] = {}
    for position in range(start, len(stream)):
        pieces: list[str] = []
        numbers: list[int] = []
        rests: list[str] = []
        for offset in range(position, min(len(stream), position + _TOC_WINDOW_LINES + 2)):
            line = stream[offset][1]
            piece = _key(line)
            if not piece:
                continue  # "●" 장식 줄
            pieces.append(piece)
            joined = "".join(pieces)
            if len(joined) > longest + 3 or len(pieces) > _TOC_WINDOW_LINES:
                break
            index.setdefault(joined, []).append(position)
            # 번호가 홀로 선 줄("028") 또는 줄 끝에 떨어져 붙은 번호("… 것은   028")를 따로 뗀다
            numbered = _LINE_NUMBER.match(line)
            if numbered is not None:
                numbers.append(int(numbered.group("num")))
                rests.append(_key(numbered.group("rest") or ""))
            else:
                rests.append(piece)
            if len(numbers) == 1 and len(pieces) >= 2:
                index.setdefault(_numbered_key(numbers[0], "".join(rests)), []).append(position)
    return index


def _ordered_matches(candidates: list[list[int]]) -> list[int | None]:
    """항목마다 본문 위치 후보 중 하나를 골라, 차례 순서대로 위치가 늘어나는 가장 긴 조합을 만든다.

    같은 제목이 본문 인용으로 다시 나와도 순서가 어긋나는 후보는 빠진다. 고르지 못한 항목은 None.
    """
    # (항목, 위치) 쌍을 항목 오름차순 · 위치 내림차순으로 늘어놓고 위치의 최장 증가 부분열을 찾으면
    # 항목당 최대 1개만 고르게 된다.
    pairs = [
        (entry_index, position)
        for entry_index, positions in enumerate(candidates)
        for position in sorted(set(positions), reverse=True)
    ]
    tails: list[int] = []  # 길이 k+1 증가열의 마지막 위치를 가진 pairs 번호
    parent: list[int] = [-1] * len(pairs)
    for pair_index, (_, position) in enumerate(pairs):
        low, high = 0, len(tails)
        while low < high:
            middle = (low + high) // 2
            if pairs[tails[middle]][1] < position:
                low = middle + 1
            else:
                high = middle
        parent[pair_index] = tails[low - 1] if low > 0 else -1
        if low == len(tails):
            tails.append(pair_index)
        else:
            tails[low] = pair_index
    chosen: list[int | None] = [None] * len(candidates)
    cursor = tails[-1] if tails else -1
    while cursor != -1:
        entry_index, position = pairs[cursor]
        chosen[entry_index] = position
        cursor = parent[cursor]
    return chosen


def _display_title(title: str) -> str:
    """"심 정" 처럼 두 글자 이상을 낱글자로 띄운 제목도 붙인다(``clean_title`` 은 세 글자부터)."""
    cleaned = clean_title(_CONTROL.sub(" ", title))
    if re.fullmatch(r"(?:[가-힣] )+[가-힣]", cleaned):
        cleaned = cleaned.replace(" ", "")
    return cleaned


def extract_toc_guided(chunks: list[Chunk]) -> list[Section]:
    """차례를 길잡이로 본문 제목을 찾는다. 차례가 없거나 절반 넘게 못 찾으면 빈 목록(구간 N 폴백)."""
    stream = _line_stream(chunks)
    toc_lines, body_start = _toc_region(stream)
    entries = parse_toc(toc_lines)
    if not entries:
        return []
    kinds = [kind for kind in _KIND_ORDER if any(entry.kind == kind for entry in entries)]
    level_of = {kind: kinds.index(kind) + 1 for kind in kinds}
    targets = [_targets(entry) for entry in entries]
    longest = max(len(target) for group in targets for target in group)
    index = _window_index(stream, body_start, longest)
    candidates = [sorted({p for target in group for p in index.get(target, [])}) for group in targets]
    chosen = _ordered_matches(candidates)
    matched = sum(1 for position in chosen if position is not None)
    if matched < 2 or matched < len(entries) * _TOC_MIN_COVERAGE:
        return []
    found: list[tuple[int, int, str, str | None]] = [
        (stream[position][0], level_of[entry.kind], _display_title(entry.title), None)
        for entry, position in zip(entries, chosen, strict=True)
        if position is not None
    ]
    return _to_sections(found, chunks[-1][0])


# --- 차례 목록형 (참부모경) -------------------------------------------------
#
# 참부모경(docx)은 천성경처럼 "제N편 제목" › "제N장 제목" › "N절 제목" 3단계다. 다만
#   - 책 앞 전체 차례 뒤에 편마다 차례가 한 번 더 실리고, 본문 각 편 앞에도 "제N편 …" / "|차례|" /
#     " 제1장 …" / "  1절 …\t24" 꼴 편 차례가 다시 나온다. 차례의 편·장 줄은 쪽 번호가 없어
#     본문 헤딩과 글이 같다.
#   - 본문 헤딩 표기가 섞였다("1절" · "제3절" · 앞 공백·탭).
# 그래서 줄마다 "다음에 오는 헤딩 아닌 줄"을 본다. 그 줄이 쪽 번호 줄(차례 항목)이나 "|차례|" 표지면
# 차례 묶음 안의 헤딩이고, 말씀 본문이면 본문 헤딩이다. 본문 헤딩도 차례에 같은 제목이 있을 때만
# 받는다 — 차례에 없는 제목은 만들지 않는다. 편·장·절이 아닌 차례 항목("머리말 3",
# "참부모님 주요 섭리 실록 1591")은 같은 글만 있는 줄을 찾아 1단계로 넣는다.

_LISTED_HEADINGS: tuple[tuple[int, re.Pattern[str]], ...] = (
    (1, re.compile(r"^제\s*(?P<num>\d{1,2})\s*편\s+(?P<title>\S.*)$")),
    (2, re.compile(r"^제\s*(?P<num>\d{1,2})\s*장\s+(?P<title>\S.*)$")),
    # "4 절대신앙…" 같은 번호 말씀은 "절" 뒤에 공백이 없어 걸리지 않는다
    (3, re.compile(r"^(?:제\s*)?(?P<num>\d{1,2})\s*절\s+(?P<title>\S.*)$")),
)
# 차례 항목 줄 — 제목 뒤 쪽 번호(원문은 탭 + 숫자). 본문 쪽 표시 "p. 1049" 는 차례가 아니다.
_LISTED_PAGE_LINE = re.compile(r"^(?!p\.\s*\d)(?P<title>\S.{0,78}?)\s(?P<page>\d{1,4})$")
_LISTED_TOC_MARKER = re.compile(r"^\|?\s*차\s*례\s*\|?$")
# 차례 항목 중 본문에서 찾은 비율이 이보다 낮으면 규칙이 맞지 않는 문서로 보고 버린다(구간 N 폴백)
_LISTED_MIN_COVERAGE = 0.5


def _listed_heading(line: str) -> tuple[int, int, str] | None:
    """(레벨, 번호, 제목) 또는 None."""
    for level, pattern in _LISTED_HEADINGS:
        matched = pattern.match(line)
        if matched is not None:
            title = clean_title(matched.group("title"))
            if title:
                return level, int(matched.group("num")), title
    return None


def _page_entry_title(line: str) -> str:
    """차례 항목 줄에서 쪽 번호를 뗀 제목."""
    matched = _LISTED_PAGE_LINE.match(line)
    return clean_title(matched.group("title")) if matched is not None else ""


def extract_toc_listed(chunks: list[Chunk]) -> list[Section]:
    """차례에 실린 편·장·절 제목만 본문에서 찾는다. 차례가 없거나 절반 넘게 못 찾으면 빈 목록."""
    stream = _line_stream(chunks)
    lines = [line for _, line in stream]
    page_line = [bool(_LISTED_PAGE_LINE.match(line)) for line in lines]
    marker = [bool(_LISTED_TOC_MARKER.match(line)) for line in lines]
    heading = [
        None if page_line[i] or marker[i] else _listed_heading(line) for i, line in enumerate(lines)
    ]

    # 헤딩 줄 → 차례 묶음 안인가. 뒤에서부터 "다음 헤딩 아닌 줄이 차례 줄인가" 를 끌어온다.
    in_toc = [False] * len(lines)
    next_is_toc = False
    for i in range(len(lines) - 1, -1, -1):
        if heading[i] is not None:
            in_toc[i] = next_is_toc
        else:
            next_is_toc = page_line[i] or marker[i]

    # 차례 항목 목록 — 편·장·절은 (레벨, 비교용 글) → 차례 제목, 그 밖의 항목은 비교용 글 → 제목
    listed: dict[tuple[int, str], str] = {}
    extras: dict[str, str] = {}
    first_body = next(
        (i for i in range(len(lines)) if heading[i] is not None and not in_toc[i]), len(lines)
    )
    for i, line in enumerate(lines):
        parsed = heading[i]
        if page_line[i]:
            entry_title = _page_entry_title(line)
            entry = _listed_heading(entry_title)
            if entry is not None:
                listed.setdefault((entry[0], _key(entry[2])), entry[2])
            elif i < first_body and entry_title:
                extras.setdefault(_key(entry_title), entry_title)
        elif parsed is not None and in_toc[i]:
            listed.setdefault((parsed[0], _key(parsed[2])), parsed[2])
    if not listed:
        return []

    def toc_like(position: int) -> bool:
        return 0 <= position < len(lines) and (
            page_line[position] or marker[position] or heading[position] is not None
        )

    # 본문 속 외톨이 쪽 번호 헤딩 — 원문 조판 실수로 본문 절 제목에 쪽 번호가 붙은 줄("3절 천일국 국민의 생활 1570").
    # 앞뒤가 모두 말씀 본문이면 차례가 아니라 본문 헤딩으로 본다.
    lone: dict[int, tuple[int, int, str]] = {}
    for i in range(first_body, len(lines)):
        if page_line[i] and not toc_like(i - 1) and not toc_like(i + 1):
            entry = _listed_heading(_page_entry_title(lines[i]))
            if entry is not None:
                lone[i] = entry

    last_number = {level: 0 for level, _ in _LISTED_HEADINGS}
    found: list[tuple[int, int, str, str | None]] = []
    matched: set[tuple[int, str]] = set()
    for i, (chunk_index, line) in enumerate(stream):
        parsed = lone.get(i) or heading[i]
        if parsed is None and (page_line[i] or marker[i]):
            continue
        if parsed is None:
            extra = extras.get(_key(line))
            if extra is not None and (not found or found[-1][2] != extra):
                found.append((chunk_index, 1, extra, None))
                for level in last_number:
                    last_number[level] = 0
            continue
        level, number, title = parsed
        key = (level, _key(title))
        # 본문 편 머리는 "제N편 …" 바로 뒤에 그 편 차례("|차례|")가 붙는다 — 이 줄이 편의 시작이다.
        # (6편처럼 편 차례 뒤에 편 줄이 다시 나오지 않는 편도 있다.)
        cover = level == 1 and i > first_body and i + 1 < len(lines) and marker[i + 1]
        if (in_toc[i] and not cover) or key not in listed:
            continue
        if not _accepts(number, title, last_number[level], ""):
            continue
        last_number[level] = number
        for deeper in last_number:
            if deeper > level:
                last_number[deeper] = 0
        matched.add(key)
        found.append((chunk_index, level, listed[key], None))

    if len(matched) < len(listed) * _LISTED_MIN_COVERAGE:
        return []
    return _to_sections(found, chunks[-1][0])
