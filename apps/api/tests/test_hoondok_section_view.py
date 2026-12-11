"""구간 앞뒤를 목차 제목 줄에 맞추는 표시 범위(section_view) — 운영 원리강론 청크 모양을 줄여 옮긴 표본."""

from app.modules.hoondok.reading.section_view import has_text, heading_offset, is_junk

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
    merged = "앞 글이다.\n\n제4절 복귀섭리연장시대 426 복귀섭리연장시대는 형상적 동시성의 시대인 복귀섭리시대를 실체적으로"
    assert heading_offset(merged, ["복귀섭리연장시대"]) == len("앞 글이다.\n\n")


def test_body_quoting_a_title_is_not_a_heading():
    body = "그러므로 창조목적을 완성한 인간은 하나님의 성전이 되는 것이다. 이것을 우리는 알 수 있다."
    assert heading_offset(body, ["창조목적"]) is None
    assert heading_offset("아무 제목도 없다.", []) is None


def test_junk_only_lead_is_not_text():
    assert is_junk("back") and is_junk(" Back ") and not is_junk("백성")
    assert not has_text(CHAPTER_START, len("back\n\n"))
    assert has_text(SECTION_START, SECTION_START.index("제2절"))
