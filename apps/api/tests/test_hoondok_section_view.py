"""구간 앞뒤를 목차 제목 줄에 맞추는 표시 범위(section_view) — 운영 원리강론·천성경·평화경 청크 모양을 줄여 옮긴 표본."""

from app.modules.hoondok.reading.section_view import (
    has_text,
    heading_offset,
    hidden_starts,
    is_junk,
    toc_paragraphs,
)

# 장 첫 청크: 쪽 이동 찌꺼기 "back" 뒤에 장 제목(낱글자 띄어쓰기가 붙은 채)과 머리말이 온다
CHAPTER_START = "back\n\n제 1 장창조원리\n\n인간은 오랜 역사의 기간을 두고 고민하여 왔다.\n\nⅠ. 하나님의 이성성상"
# 절 첫 청크: 앞 절 마지막 문단 뒤에 절 제목이 온다
SECTION_START = (
    "피조물도 이성성상으로 되어 있는 것이다.\n\n이제 우리는 근본을 알 수 있는 것이다."
    "\n\n제2절 만유원력과 수수작용 및 사위기대\n\nⅠ.만유원력\n\n하나님은 모든 존재의 창조주로서"
)


def test_heading_after_junk_and_previous_tail():
    assert heading_offset(CHAPTER_START, ["창조원리", "하나님의 이성성상과 피조세계"]) == len("back\n\n")
    cut = heading_offset(SECTION_START, ["만유원력과 수수작용 및 사위기대"])
    assert cut is not None and SECTION_START[cut:].startswith("제2절 만유원력")


def test_heading_with_page_number_or_body_on_same_paragraph():
    # 쪽 번호가 붙은 제목 줄, 제목과 본문이 한 문단으로 붙은 줄도 제목으로 본다
    assert heading_offset("앞 글이다.\n\n제2장 타락론 70\n\n인간은", ["타락론"]) == len("앞 글이다.\n\n")
    merged = (
        "앞 글이다.\n\n제4절 복귀섭리연장시대 426 복귀섭리연장시대는 형상적 동시성의 시대인 복귀섭리시대를 실체적으로"
    )
    assert heading_offset(merged, ["복귀섭리연장시대"]) == len("앞 글이다.\n\n")


def test_body_quoting_a_title_is_not_a_heading():
    body = "그러므로 창조목적을 완성한 인간은 하나님의 성전이 되는 것이다. 이것을 우리는 알 수 있다."
    assert heading_offset(body, ["창조목적"]) is None
    assert heading_offset("아무 제목도 없다.", []) is None


def test_junk_only_lead_is_not_text():
    assert is_junk("back") and is_junk(" Back ") and not is_junk("백성")
    assert not has_text(CHAPTER_START, len("back\n\n"))
    assert has_text(SECTION_START, SECTION_START.index("제2절"))


# 천성경 편 첫머리: 앞 편 꼬리 뒤에 책 안 차례 쪽이 오고, 장 제목 줄은 원문 데이터에서 빠졌다
VOLUME_TOC = (
    "다 할 때는 그 뜻이 이루어집니다.\n\n| 차 례 |\n\n제1장 만물 창조와 그 의미 599"
    "\n\n1절 만물에서 배운다 599\n\n2절 만물 창조의 의미 604"
)
# 다음 조각으로 이어진 차례 두 줄 뒤에 실제 장·절이 시작한다(장 제목 줄 없이 "1절"부터)
TOC_TAIL = (
    "2절 참부모와 참가정 124\n\n3절 참사랑의 길 135\n\n1절 하나님의 창조\n\n1 우주는 단순히 물질에 근원하였습니다."
)
# 평화경 편 차례: "… 차례" 표지가 첫 줄 끝에 붙고 날짜·쪽 번호가 달린 말씀 목록이 이어진다
SPEECH_TOC = (
    "제3편 종교와 이상세계 355 차례\n\n-----------\n\n"
    "1. 한 분의 하나님과 하나의 세계종교 (1972.2.3) 355\n\n2. 기독교의 새로운 장래 (1974.3.9) 366"
    "\n\n1. 한 분의 하나님과 하나의 세계종교\n\n날 짜 : 1972년 2월 3일"
)


def _visible(text: str) -> list[str]:
    hidden = set(hidden_starts(text))
    out, offset = [], 0
    for paragraph in text.split("\n\n"):
        if offset not in hidden:
            out.append(paragraph)
        offset += len(paragraph) + 2
    return out


def test_in_book_toc_is_hidden():
    assert _visible(VOLUME_TOC) == ["다 할 때는 그 뜻이 이루어집니다."]
    assert _visible(TOC_TAIL) == ["1절 하나님의 창조", "1 우주는 단순히 물질에 근원하였습니다."]
    assert _visible(SPEECH_TOC) == ["1. 한 분의 하나님과 하나의 세계종교", "날 짜 : 1972년 2월 3일"]


def test_page_numbered_headings_and_sentences_stay():
    # 원리강론 본문 제목·문장 끝에도 쪽 번호가 붙는다 — 한두 줄은 차례가 아니다
    body = [
        "실패를 반복한 것이 되어 버렸다. 295",
        "(2) 아브라함의 이삭 헌제 296",
        "세우시어 이삭 헌제로써 탕감복귀하시려는 섭리를 하실 수 있었던 것인가?",
    ]
    assert toc_paragraphs(body) == set()
    assert toc_paragraphs(["제2장 타락론 70", "Ⅰ. 죄의 뿌리 71", "인간은 누구나 악을 버리고"]) == set()


def test_missing_chapter_heading_falls_back_to_first_section_or_toc_marker():
    # 장 제목 줄이 없으면 첫 "1절" 줄에서, 편 첫머리면 차례 표지에서 시작한다(차례 줄 "1절 … 599" 는 건너뛴다)
    cut = heading_offset(TOC_TAIL, ["참부모와 메시아"])
    assert cut is not None and TOC_TAIL[cut:].startswith("1절 하나님의 창조")
    cut = heading_offset(VOLUME_TOC, ["참만물"])
    assert cut is not None and VOLUME_TOC[cut:].startswith("| 차 례 |")
    assert has_text(VOLUME_TOC, cut)
    assert not has_text(SPEECH_TOC, SPEECH_TOC.index("1. 한 분의 하나님과 하나의 세계종교\n\n날"))


def test_cheonseong_section_number_head():
    # 천성경 3단계 "1절 하나님의 실존" 줄도 제목 줄이다
    text = "앞 절 끝 문장입니다.\n\n1절 하나님의 실존\n\n1 선생님은 오랜 기도 끝에"
    assert heading_offset(text, ["하나님의 실존"]) == len("앞 절 끝 문장입니다.\n\n")


def test_chambumo_pyeon_toc_after_marker_and_link_words_are_hidden():
    # 참부모경 편 첫머리: 링크 글자 "before" · 편 줄 · "|차례|" · 쪽 번호 없는 장 줄 · 절 차례 두 줄(조각 끝)
    text = (
        "8 어머님에 대해 얘기할 수 있는 것은 승리적인 신앙이었다는 것입니다.\n\nbefore\n\n"
        "제3편 공식노정 출발과 세계기독교통일신령협회 창립\n\n|차례|\n\n제1장 참아버님의 공식노정 출발\n\n"
        "1절 공식노정 출발과 기독교단의 불신 207\n\n2절 평양 전도생활과 대동보안서 섭리 217"
    )
    assert _visible(text) == [
        "8 어머님에 대해 얘기할 수 있는 것은 승리적인 신앙이었다는 것입니다.",
        "제3편 공식노정 출발과 세계기독교통일신령협회 창립",
    ]
    assert is_junk("next") and is_junk("before")
