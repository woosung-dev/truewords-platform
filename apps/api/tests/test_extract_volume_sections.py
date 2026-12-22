"""장 목차 추출 규칙 회귀 (PLAN-HD-007 트랙 D · section_rules).

고정 표본은 2026-09-23 운영 사본에서 확인한 조판 형태를 축약한 것이다.
실데이터 커버리지는 `scripts/extract_volume_sections.py --dry-run` 이 따로 낸다.
"""

import gzip
import json
from pathlib import Path

import pytest

from app.modules.hoondok.reading.section_rules import (
    clean_title,
    extract_sections,
    normalize_spoken_on,
)


def _levels(sections: list[dict], level: int) -> list[str]:
    return [str(item["title"]) for item in sections if item["level"] == level]


_FIXTURES = Path(__file__).parent / "fixtures"


def _skeleton(name: str) -> list[tuple[int, str]]:
    """운영과 같은 python-docx 추출 + recursive 700/150 청크(참부모경 3,569 · 창조원리 78)의 골격.

    60자 넘는 본문 줄은 앞 12자만 남기고 줄였다 — 헤딩 후보는 모두 60자 이하라 추출 결과는 원본 청크와 같다.
    """
    rows = json.loads(gzip.decompress((_FIXTURES / name).read_bytes()))
    return [(int(index), str(text)) for index, text in rows]


# --- 공통 헬퍼 -------------------------------------------------------------


def test_clean_title_collapses_fully_spaced_hangul():
    assert clean_title("창 조 원 리") == "창조원리"
    # 일부만 띄어쓴 정상 제목은 그대로 둔다
    assert clean_title("이상세계의 주역이 될 여성") == "이상세계의 주역이 될 여성"


def test_normalize_spoken_on():
    assert normalize_spoken_on("1956년 4월 8일(日), 전 본부교회.") == "1956-04-08"
    assert normalize_spoken_on("날짜 없음") is None
    assert normalize_spoken_on("1956년 13월 8일") is None


def test_unknown_series_and_empty_input():
    assert extract_sections("mother_anthology", [(0, "본문")]) == []
    assert extract_sections("cheonseong_gyeong", []) == []


# --- 천성경 ----------------------------------------------------------------

CHEONSEONG = [
    (0, "천성경\n| 차 례 |"),
    (1, "제1편 하나님                    21\n제2편 참부모                    141"),
    (2, "제 1 편 하나님\n제1장 하나님의 존재와 속성\n1 만물은 형상적인 꼴을 가지고 있습니다."),
    (3, "본문이 이어집니다."),
    (4, "제2장 심정과 참사랑이신 하나님\n본문."),
    (5, "제 2 편 참부모\n제1장 참부모란\n본문."),
]


def test_cheonseong_skips_toc_lines_with_page_numbers():
    sections = extract_sections("cheonseong_gyeong", CHEONSEONG)
    assert _levels(sections, 1) == ["하나님", "참부모"]
    assert _levels(sections, 2) == [
        "하나님의 존재와 속성",
        "심정과 참사랑이신 하나님",
        "참부모란",
    ]
    first = sections[0]
    assert (first["start_chunk_index"], first["end_chunk_index"]) == (2, 4)


def test_cheonseong_sections_are_level_three_and_toc_lines_skipped():
    chunks = [
        (0, "| 차 례 |\n제1장 하나님의 존재와 속성 23\n1절 하나님의 실존 23\n2절 근원이요 본체이신 하나님 44"),
        (1, "제 1 편 하나님\n제1장 하나님의 존재와 속성\n1절 하나님의 실존\n1 선생님은 오랜 기도 끝에"),
        (2, "2절 근원이요 본체이신 하나님\n본문."),
        (3, "제2장 심정과 참사랑이신 하나님\n1절 심정이신 하나님\n본문."),
    ]
    sections = extract_sections("cheonseong_gyeong", chunks)
    assert _levels(sections, 3) == ["하나님의 실존", "근원이요 본체이신 하나님", "심정이신 하나님"]
    assert [item["start_chunk_index"] for item in sections if item["level"] == 3] == [1, 2, 3]


# --- 평화경 ----------------------------------------------------------------

PYEONGHWA = [
    (0, "제1편 참평화의 근본원리\t17\n제2편 하나님의 조국과 평화왕국\t199"),
    (1, "제1편 참평화의 근본원리\t19\t차례\n1. 하나님과 인간을 위한 이상세계 (1972.2.4)\t19"),
    (
        2,
        "제1편 참평화의 근본원리\t19\t차례\n1. 하나님과 인간을 위한 이상세계 (1972.2.4)\n날 짜 : 1972년 2월 4일\n본문.",
    ),
    (3, "2. 인간에 대한 하나님의 소망\n날 짜 : 1973년 10월 20일\n본문."),
    (4, "제2편 하나님의 조국과 평화왕국\t200\t차례\n1. 통일교회 창립 의의와 배경\t201"),
    (5, "1. 통일교회 창립 의의와 배경 (1970.7.15)\n날 짜 : 1970년 7월 15일\n본문."),
]


def test_pyeonghwa_uses_running_header_for_pyeon_and_confirms_speech():
    sections = extract_sections("pyeonghwa_gyeong", PYEONGHWA)
    assert _levels(sections, 1) == ["참평화의 근본원리", "하나님의 조국과 평화왕국"]
    assert _levels(sections, 2) == [
        "하나님과 인간을 위한 이상세계",
        "인간에 대한 하나님의 소망",
        "통일교회 창립 의의와 배경",
    ]
    speeches = [item for item in sections if item["level"] == 2]
    assert speeches[0]["spoken_on"] == "1972-02-04"
    # 앞머리 전체 목차(청크 0)는 건너뛴다
    assert sections[0]["start_chunk_index"] == 2


def test_pyeonghwa_ignores_numbered_line_without_date_confirmation():
    chunks = [
        (0, "1. 하나님과 인간을 위한 이상세계 (1972.2.4)\n날 짜 : 1972년 2월 4일"),
        (1, "1. 이것은 본문 안의 열거일 뿐입니다\n계속되는 문장."),
    ]
    assert len(extract_sections("pyeonghwa_gyeong", chunks)) == 1


def test_pyeonghwa_speech_without_date_and_subtitles():
    # 날짜 줄이 없는 말씀("14. 천국을 여는 문 참가정")은 바로 다음 번호일 때만 말씀으로 받는다.
    # 소제목(3단계)은 번호 없는 짧은 줄 + 다음 줄이 본문 문단일 때만, 시 행·서명·항목 줄은 받지 않는다.
    body = "본문 문단입니다. " * 6 + "(평화경 p. 655, 천국을 여는 문 참가정)"
    chunks = [
        (0, "13. 하나님의 절대평화이상 모델 (2006.11.21)\n날 짜 : 2006년 11월 21일\n" + body),
        (1, "이상세계는 어디서부터 추구해야 할 것인가\n" + body),
        (2, "마음엔 두려움이 없고\n머리는 높이 쳐들려 있는 곳\n지식은 자유스럽고\n" + body),
        (3, "내 용 : 미국 뉴욕타임스에 게재된 전면 광고\n" + body + "\n문선명 목사 드림"),
        (4, "14. 천국을 여는 문 참가정\n이 말씀은 8대 교재 교본의 하나입니다."),
        (5, "제1장 가정은 천국의 중심 모형\n가정은 모든 존재의 중심 모델\n" + body),
        (6, "3. 본문 안의 열거는 말씀이 아니다\n" + body),
    ]
    sections = extract_sections("pyeonghwa_gyeong", chunks)
    assert _levels(sections, 2) == ["하나님의 절대평화이상 모델", "천국을 여는 문 참가정"]
    subtitles = _levels(sections, 3)
    for expected in [
        "이상세계는 어디서부터 추구해야 할 것인가",
        "가정은 천국의 중심 모형",
        "가정은 모든 존재의 중심 모델",
    ]:
        assert expected in subtitles
    # 시 행(다음 줄도 짧은 줄)·항목 줄·서명·본문 열거는 소제목이 아니다
    for rejected in [
        "마음엔 두려움이 없고",
        "머리는 높이 쳐들려 있는 곳",
        "내 용 : 미국 뉴욕타임스에 게재된 전면 광고",
    ]:
        assert rejected not in subtitles
    assert not any("드림" in title or "열거" in title for title in subtitles)
    speech = next(item for item in sections if item["title"] == "천국을 여는 문 참가정")
    assert (speech["start_chunk_index"], speech["end_chunk_index"]) == (4, 6)


# --- 원리강론 · 통일사상요강 ------------------------------------------------

WONRI = [
    (0, "제 1 장 창 조 원 리\n제 1 절 하나님의 이성성상과 피조세계\n본문."),
    (1, "제2절 만유원력과 수수작용 89\n본문."),
    (2, "제2절 만유원력과 수수작용\n같은 절이 겹쳐 실린 경우."),
    (3, "제2장 타락론 70\n제1절 죄의 뿌리\n본문."),
    (
        4,
        "제7장 제1절). 그러나 인간은 타락으로 인하여, 이러한 가치를 모두 잃어버리고 말았다.\n본문.",
    ),
    (5, "제1장 복귀기대섭리시대\n본문."),
]


def test_wonri_handles_page_suffix_restart_and_body_citation():
    sections = extract_sections("wonri_gangron", WONRI)
    assert _levels(sections, 1) == ["창조원리", "타락론", "복귀기대섭리시대"]
    assert _levels(sections, 2) == [
        "하나님의 이성성상과 피조세계",
        "만유원력과 수수작용",
        "죄의 뿌리",
    ]


def test_wonri_roman_subheadings_are_level_three():
    chunks = [
        (0, "제 1 장 창 조 원 리\n제 1 절 하나님의 이성성상과 피조세계\nⅠ. 하나님의 이성성상 22\n본문."),
        (1, "Ⅱ. 하나님과 피조세계와의 관계\n본문."),
        (2, "Ⅱ. 하나님과 피조세계와의 관계\n같은 제목이 겹쳐 실린 경우."),
        (3, "제2절 만유원력과 수수작용\nⅠ.만유원력\n본문."),
    ]
    sections = extract_sections("wonri_gangron", chunks)
    assert _levels(sections, 3) == ["하나님의 이성성상", "하나님과 피조세계와의 관계", "만유원력"]
    first = next(item for item in sections if item["level"] == 3)
    assert (first["start_chunk_index"], first["end_chunk_index"]) == (0, 0)


def test_tongil_thought_finds_chapters_without_sections():
    chunks = [
        (0, "三. 統一方法論... 676\n제1장 원 상 론\nTheory of the Original Image"),
        (1, "본문."),
        (2, "제2장 존 재 론\n본문."),
    ]
    sections = extract_sections("tongil_thought", chunks)
    assert _levels(sections, 1) == ["원상론", "존재론"]
    assert _levels(sections, 2) == []


# --- 자서전 ----------------------------------------------------------------


def test_autobiography_chapter_and_quoted_subheadings():
    chunks = [
        (0, "﻿1장. 밥이 사랑이다\n\n‘아버지 등에 업혀 배운 평화’\n\n본문."),
        (1, "‘아버지 등에 업혀 배운 평화’\n같은 소제목이 겹쳐 실린 경우."),
        (2, "‘사람들에게 밥을 먹이는 기쁨’\n본문."),
        (3, "2장. 눈물로 채운 마음의 강\n본문."),
    ]
    sections = extract_sections("chambumo_autobiography", chunks)
    assert _levels(sections, 1) == ["밥이 사랑이다", "눈물로 채운 마음의 강"]
    assert _levels(sections, 2) == ["아버지 등에 업혀 배운 평화", "사람들에게 밥을 먹이는 기쁨"]


# --- 말씀선집 --------------------------------------------------------------

FATHER = [
    (0, "文鮮明先生말씀選集\n머 리 말"),
    (1, "차    례\n  머리말 …………………………………………………… 3"),
    (2, "01)\n승리하는 하나님의 정병이 되자\n<기 도> 아버님."),
    (3, "본문이 이어집니다.\n1956년 4월 8일(日), 전 본부교회."),
    (4, "8   승리하는 하나님의 정병이 되자\n본문."),
    (20, "2)\n하나님의 자랑이 된 예수 그리스도\n본문."),
    (21, "10   하나님의 자랑이 된 예수 그리스도\n본문.\n1957년 3월 3일, 전 본부교회."),
]


def test_father_anthology_segments_by_ordinal_and_signature():
    sections = extract_sections("father_anthology", FATHER)
    assert [item["level"] for item in sections] == [1, 1]
    assert _levels(sections, 1) == [
        "승리하는 하나님의 정병이 되자",
        "하나님의 자랑이 된 예수 그리스도",
    ]
    assert sections[0]["start_chunk_index"] == 2
    assert sections[0]["end_chunk_index"] == 19
    assert sections[0]["spoken_on"] == "1956-04-08"
    assert sections[0]["place"] == "전 본부교회"


def test_father_anthology_falls_back_to_page_headers():
    """번호 줄·날짜 서명이 없고 쪽 머리글만 있는 권(예: 일부 200 번대)."""
    chunks = [
        (0, "머 리 말\n차    례"),
        (1, "8   첫 번째 말씀\n본문."),
        (2, "9   첫 번째 말씀\n본문."),
        (20, "10   두 번째 말씀\n본문."),
    ]
    sections = extract_sections("father_anthology", chunks)
    assert _levels(sections, 1) == ["첫 번째 말씀", "두 번째 말씀"]


def test_father_anthology_without_signals_returns_nothing():
    chunks = [(0, "머 리 말"), (1, "제목 없는 본문."), (2, "이어지는 본문.")]
    assert extract_sections("father_anthology", chunks) == []


# --- 불변식 ----------------------------------------------------------------


# --- 2020 기념문집 (차례 안내형) ---------------------------------------------
# 원본 PDF(06 미래의 희망 퓨어워터 · 07 신종족메시아와 천보원 비전 · 17 참부모님 100선 휘호)를
# 운영 적재와 같은 pymupdf + recursive 700/150 으로 잘라 본 조판을 줄여 옮겼다.

# 06 형식: "제1부" / "1장 … _ 쪽" / "1. … • 쪽". 본문 제목은 "1장" / "●" / "제목", "1" / "제목" 으로 갈라진다.
COMMEMORATIVE_06 = [
    (0, "미래의 희망 퓨어워터\n| 머리말 |\n교육이란 하늘부모님을 닮도록 자녀를 양육하는 것이며"),
    (
        1,
        "차례\n머리말 • 2\n제1부 참된 자녀교육의 기준\n1장 참부모님의 교육철학 _ 8\n1. 교육목표 • 11\n"
        "2. 교육이념 • 18\n2장 참부모님께서 받으신 교육 _ 61\n1. 참아버님께서 받으신 교육 • 65",
    ),
    (2, "제2부 참된 자녀교육\n1장 가정과 자녀교육의 중요성 _ 154\n1. 자녀교육의 중요성 • 158\n차례\n5"),
    (3, "일러두기\n1. 세계평화통일가정연합에서는 하나님을 인류의 부모라고 보기 때문에"),
    # 앞 청크 꼬리의 제목이 다음 청크 머리에 겹쳐 실린다 — 본문이 이어지는 다음 청크를 시작으로 본다
    (4, "4. 한학자 총재 말씀의 경우 ‘TM’으로 표기했습니다.\n제1부\n참된 자녀교육의 기준\n1장\n●\n참부모님의 교육철학"),
    (5, "제1부\n참된 자녀교육의 기준\n1장\n●\n참부모님의 교육철학\n참부모님은 하늘부모님을 닮은 자녀를 양육하는 것을"),
    # 쪽 머리글("제1부 참된 자녀교육의 기준 11")은 쪽 번호가 붙어 제목이 아니다
    (6, "제1부 참된 자녀교육의 기준 11\n1\n교육목표\n1) 하나님을 닮은 인간\n여러분은 아들딸을 어떻게 길러야 되느냐?"),
    # 본문 문장 속 제목 인용은 줄 전체가 같지 않아 걸리지 않는다
    (7, "18 미래의 희망 퓨어워터\n2\n교육이념\n교육이념은 참사랑입니다. (076-288, 1975.03.07)"),
    (8, "2장\n●\n참부모님께서 받으신 교육\n참아버님께서 받으신 교육은 서당에서 시작되었다."),
    (9, "제1부 참된 자녀교육의 기준 65\n1\n참아버님께서 받으신 교육\n1) 가훈"),
    (10, "제2부\n참된 자녀교육\n1장\n●\n가정과 자녀교육의 중요성\n가정은 최고의 교육장소다."),
    (11, "1\n자녀교육의 중요성\n자녀교육은 부모의 책임입니다."),
    (12, "끝 본문."),
]

# 07 형식: "제1장 …"(쪽 없음) / "1 … _ 쪽" / "1) … • 쪽". 본문 장 제목은 세 줄로 꺾인다.
COMMEMORATIVE_07 = [
    (
        0,
        "차례\n머리말 • 2\n제1장 신종족메시아의 섭리와 사명\n1\t 하늘부모님의 꿈 _ 13\n"
        "1) 하늘부모님의 꿈과 참부모, 참가정 • 13\n2) 축복가정의 숙명적 책임 • 20\n2\t 환고향 _ 28\n"
        "1) 신종족메시아 선포 • 28",
    ),
    (1, "일러두기\n5. 《평화경》 출처의 말씀은 ‘평’으로 표기했습니다.\n제1장\n신종족메시아의 \n섭리와 사명"),
    (2, "제1장 신종족메시아의 섭리와 사명 11\n●\n하늘부모님은 창조 이전부터 꿈이 있으셨다."),
    (3, "제1장 신종족메시아의 섭리와 사명 13\n1\n하늘부모님의 꿈\n1) 하늘부모님의 꿈과 참부모, 참가정\n천지의 중심은"),
    (4, "(077-106, 1975.04.01)\n2) 축복가정의 숙명적 책임\n여러분은 가정을 구원하기 위한 구주가 되어야 합니다."),
    (5, "2\n환고향\n1) 신종족메시아 선포\n고향에 돌아가라."),
]

# 17 휘호집: 번호가 제목 뒤나 긴 제목 중간 줄에 홀로 끼고, 차례 제목에 제어 문자(\x07)가 섞였다.
COMMEMORATIVE_17 = [
    (
        0,
        "차례\n머리말 • 2\n제1부 참부모님과 효정천원\n001\t 천일국 진성덕황제 • 10\n"
        "002 심원지화향 천애지대원 • 13\n제2부 연두표어\n028\t \x07참하나님을 절대로 자랑하고 사랑하는 것은\n"
        "3억6천만쌍 축복완성과 사탄세계 혈통단절 • 73",
    ),
    (1, "일러두기\n4. 한학자 총재 말씀의 경우 ‘TM’으로 표기했습니다."),
    (2, "제1부\n참부모님과 효정천원\n10 참부모님 100선 휘호\n001\n천일국 진성덕황제\n1984년 휘호"),
    (3, "제1부 참부모님과 효정천원 13\n심원지화향 천애지대원\n002\n심원지화향 천애지대원(心園之花香 天涯之大願)"),
    (
        4,
        "제2부\n연두표어\n제2부 연두표어 73\n참하나님을 절대로 자랑하고 사랑하는 것은 \t 028\n3억6천만쌍 축복완성과 사탄세계 혈통단절",
    ),
    (5, "1998년 표어입니다."),
]


def test_commemorative_06_parts_chapters_items_from_toc():
    sections = extract_sections("commemorative_2020", COMMEMORATIVE_06)
    assert _levels(sections, 1) == ["참된 자녀교육의 기준", "참된 자녀교육"]
    assert _levels(sections, 2) == ["참부모님의 교육철학", "참부모님께서 받으신 교육", "가정과 자녀교육의 중요성"]
    assert _levels(sections, 3) == ["교육목표", "교육이념", "참아버님께서 받으신 교육", "자녀교육의 중요성"]
    starts = {str(item["title"]): item["start_chunk_index"] for item in sections}
    # 4번 청크 꼬리와 5번 청크 머리에 겹친 제목은 5번에서 시작한다
    assert starts["참된 자녀교육의 기준"] == 5 and starts["참부모님의 교육철학"] == 5
    assert starts["교육목표"] == 6 and starts["교육이념"] == 7 and starts["참아버님께서 받으신 교육"] == 9
    first = sections[0]
    assert (first["end_chunk_index"], first["spoken_on"], first["place"]) == (9, None, None)


def test_commemorative_07_joins_wrapped_heading_lines():
    sections = extract_sections("commemorative_2020", COMMEMORATIVE_07)
    assert [(item["level"], item["title"], item["start_chunk_index"]) for item in sections] == [
        (1, "신종족메시아의 섭리와 사명", 1),
        (2, "하늘부모님의 꿈", 3),
        (3, "하늘부모님의 꿈과 참부모, 참가정", 3),
        (3, "축복가정의 숙명적 책임", 4),
        (2, "환고향", 5),
        (3, "신종족메시아 선포", 5),
    ]


def test_commemorative_17_number_after_or_inside_title():
    sections = extract_sections("commemorative_2020", COMMEMORATIVE_17)
    assert _levels(sections, 1) == ["참부모님과 효정천원", "연두표어"]
    assert [(item["title"], item["start_chunk_index"]) for item in sections if item["level"] == 2] == [
        ("천일국 진성덕황제", 2),
        ("심원지화향 천애지대원", 3),
        ("참하나님을 절대로 자랑하고 사랑하는 것은 3억6천만쌍 축복완성과 사탄세계 혈통단절", 4),
    ]


def test_commemorative_without_toc_or_matches_falls_back_to_nothing():
    # 차례가 없으면 만들지 않는다
    assert extract_sections("commemorative_2020", [(0, "제1부\n참된 자녀교육의 기준"), (1, "본문")]) == []
    # 차례는 있지만 본문에서 절반도 못 찾으면 규칙이 맞지 않는 책으로 보고 버린다(구간 N 폴백)
    chunks = [
        (0, "차례\n1장 가나다 _ 3\n2장 라마바 _ 5\n3장 사아자 _ 7\n4장 차카타 _ 9"),
        (1, "일러두기"),
        (2, "1장\n●\n가나다\n본문"),
        (3, "본문이 이어진다 라마바"),
    ]
    assert extract_sections("commemorative_2020", chunks) == []


# --- 참부모경 (차례 목록형) ---------------------------------------------------


def test_chambumo_gyeong_real_chunks_follow_the_toc():
    chunks = _skeleton("hoondok_chambumo_gyeong_skeleton.json.gz")
    assert len(chunks) == 3569
    sections = extract_sections("chambumo_gyeong", chunks)
    pyeon, jang, jeol = (_levels(sections, level) for level in (1, 2, 3))
    # 머리말 + 13편 + 참부모님 주요 섭리 실록 · 차례의 장 45 · 절 184 를 모두 찾는다
    assert (len(pyeon), len(jang), len(jeol)) == (15, 45, 184)
    assert pyeon[:3] == ["머리말", "참부모님 현현과 참부모시대", "참부모님의 성탄과 소명"]
    assert pyeon[-1] == "참부모님 주요 섭리 실록"
    assert jang[:3] == ["참부모의 복귀섭리사적 의미", "참부모님 성혼과 참부모시대", "참아버님의 성탄"]
    assert jeol[:3] == ["참부모는 인류의 참시조", "재림주 참아버지와 성신실체 참어머니", "참부모는 복귀섭리의 완성자"]
    starts = {str(item["title"]): item["start_chunk_index"] for item in sections}
    # 본문 첫 말씀 청크에서 1편이 시작한다(앞머리 차례 청크가 아니다)
    assert starts["머리말"] == 0 and starts["참부모님 현현과 참부모시대"] == 15
    # 6편은 편 차례 뒤에 편 줄이 다시 나오지 않는다 — 편 차례 머리에서 시작
    assert "세계순회와 세계선교" in pyeon
    # 본문 절 제목에 쪽 번호가 붙은 조판 실수("3절 천일국 국민의 생활\t1570")도 받는다
    assert "천일국 국민의 생활" in jeol


CHAMBUMO_MINI = [
    (0, "참부모경\n머리말\n하나님께서는 인간을 창조하시고"),
    (
        1,
        "|차례|\n머리말\t3\n제1편 가편\t19\n제2편 나편\t117\n참부모님 주요 섭리 실록\t1591\n"
        "제1편 가편\n 제1장 가장\n  1절 가절\t24\n  2절 나절\t30\n제2편 나편\n|차례|\n 제1장 다장\n  1절 다절\t120",
    ),
    (2, "제1편 가편\n 제1장 가장\n  1절 가절\n1 말씀 본문입니다. (053-166, 1972.02.19)"),
    # 본문 속 편 차례 — 편 줄 + "|차례|" + 장 줄(쪽 번호 없음) + 절 줄(쪽 번호). 장이 중복으로 잡히면 안 된다
    (3, "  제2절 나절\n2 말씀입니다.\np. 25"),
    (4, "제2편 나편\n|차례|\n 제1장 다장\n  1절 다절\t120"),
    (5, "제1장 다장\n\t1절 다절\n1 말씀입니다.\n4 절대신앙이라는 개념은 하나님으로부터 생긴 것입니다."),
    (6, "  3절 차례에 없는 절\n1 말씀입니다.\n참부모님 주요 섭리 실록\n1. 날짜순으로 정리하였다."),
]


def test_chambumo_gyeong_skips_per_pyeon_toc_and_unlisted_titles():
    sections = extract_sections("chambumo_gyeong", CHAMBUMO_MINI)
    assert [(item["level"], item["title"], item["start_chunk_index"]) for item in sections] == [
        (1, "머리말", 0),
        (1, "가편", 2),
        (2, "가장", 2),
        (3, "가절", 2),
        (3, "나절", 3),  # "제2절" 표기도 받는다
        (1, "나편", 4),  # 편 차례 머리(편 줄 + |차례|)에서 시작
        (2, "다장", 5),
        (3, "다절", 5),
        (1, "참부모님 주요 섭리 실록", 6),  # "3절 차례에 없는 절" 은 만들지 않는다
    ]


def test_chambumo_gyeong_without_toc_falls_back_to_nothing():
    assert extract_sections("chambumo_gyeong", [(0, "제1편 가편\n제1장 가장\n1절 가절\n1 본문")]) == []


# --- 창조원리 (원리강론 규칙) ---------------------------------------------------


def test_changjo_wonri_real_chunks_use_wonri_rule():
    chunks = _skeleton("hoondok_changjo_wonri_skeleton.json.gz")
    assert len(chunks) == 78
    sections = extract_sections("changjo_wonri", chunks)
    chapter, sections_2, items = (_levels(sections, level) for level in (1, 2, 3))
    # "제\xa01\xa0장\xa0창\xa0조\xa0원\xa0리" 는 NBSP·낱글자 띄어쓰기를 정리해 "창조원리"
    assert chapter == ["창조원리"]
    assert len(sections_2) == 6 and len(items) == 18
    assert sections_2[:3] == ["하나님의 이성성상과 피조세계", "만유원력과 수수작용 및 사위기대", "창조목적"]
    assert items[:3] == ["하나님의 이성성상", "하나님과 피조세계와의 관계", "만유원력"]
    # 제목 끝 쪽 번호("… 기준\xa050")는 떼고 받는다
    assert "창조본연의 가치의 결정과 그 가치의 기준" in items
    assert items[-1] == "육신과 영인체와의 상대적 관계"


@pytest.mark.parametrize(
    ("series", "chunks"),
    [
        ("cheonseong_gyeong", CHEONSEONG),
        ("pyeonghwa_gyeong", PYEONGHWA),
        ("wonri_gangron", WONRI),
        ("father_anthology", FATHER),
        ("commemorative_2020", COMMEMORATIVE_06),
        ("commemorative_2020", COMMEMORATIVE_07),
        ("chambumo_gyeong", CHAMBUMO_MINI),
        ("chambumo_gyeong", _skeleton("hoondok_chambumo_gyeong_skeleton.json.gz")),
        ("changjo_wonri", _skeleton("hoondok_changjo_wonri_skeleton.json.gz")),
    ],
)
def test_sections_do_not_overlap_within_a_level(series: str, chunks: list[tuple[int, str]]):
    sections = extract_sections(series, chunks)
    assert sections
    positions = [item["position"] for item in sections]
    assert positions == list(range(1, len(sections) + 1))
    for level in (1, 2):
        rows = [item for item in sections if item["level"] == level]
        for item in rows:
            assert item["start_chunk_index"] <= item["end_chunk_index"]
            assert len(str(item["title"])) <= 200
        for earlier, later in zip(rows, rows[1:], strict=False):
            assert earlier["end_chunk_index"] < later["start_chunk_index"]
    # level 2 구간은 자기를 품는 level 1 구간을 넘지 않는다
    parent = None
    for item in sections:
        if item["level"] == 1:
            parent = item
        elif parent is not None:
            assert parent["start_chunk_index"] <= item["start_chunk_index"]
            assert item["end_chunk_index"] <= parent["end_chunk_index"]
