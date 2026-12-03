"""말씀 후보 추출 순수 로직(content_admin/candidates.py) — 카드 적합성 판정·필터.

정성 본문(journey)이 이 필터를 쓴다. 핵심 성질은 **추출형** 이라는 것이다: 생성 LLM 을 부르지 않고 본문을 원문 그대로 넘긴다.
아래 `test_body_is_verbatim_from_corpus` 가 그 성질을 고정한다 — 깨지면 설계가 바뀐 것이다.
"""

from __future__ import annotations

import pytest

from app.modules.hoondok.content_admin.candidates import (
    clean_volume,
    filter_results,
    is_card_worthy,
    suggest_speaker,
    suggest_title,
)
from app.modules.search.hybrid import SearchResult

# 실제 코퍼스 청크를 본뜬 본문 — 기본 길이 범위(50~300자) 안이고 한국어 문장 종결로 끝난다.
GOOD_TEXT = (
    "참사랑은 직단거리를 갑니다. 종적인 사랑은 90각도 한 점밖에 없습니다. "
    "그 한 점에서 부모와 자녀가 하나 되고, 하나 된 자리에서 참된 가정이 출발하는 것입니다."
)


def _result(text: str = GOOD_TEXT, *, chunk_id: str = "pt-1", source: str = "B", volume: str = "천성경.pdf"):
    return SearchResult(text=text, volume=volume, chunk_index=0, score=0.42, source=source, chunk_id=chunk_id)


# --- 순수 판정 ---------------------------------------------------------------


@pytest.mark.parametrize(
    "text,expected",
    [
        (GOOD_TEXT, True),
        ("참부모님의 뜻을 받들어야 합니다", True),
        ("이것은 문장이 끊긴 조각이고 종결어미가", False),  # 완결되지 않은 청크
        ("참사랑에 대하여 (123-45) 말씀하셨다", False),  # 페이지 인용 조각
        ("천성경.pdf 에서 발췌한 내용입니다", False),  # 파일명 leak
        # 아래 4건은 2026-09-20 운영 코퍼스 실측에서 종결어미 규칙만으로 통과해 버린 실제 패턴이다.
        ("[편집자주: 천원사 출판국에서 교정교열했습니다] 오늘 말씀을 전합니다", False),
        ("대복이 있습니다.」응, 이대복 그런 사람들이에요", False),  # 대화 조각
        ("의 장자라구요", False),  # 문장 중간에서 잘림
        ("특별집회 천정궁에서 열려\n\n오늘 집회가 열렸습니다", False),  # 헤더 + 본문 혼합
        ("# 천애축승자 서약식 서약문을 낭독하는 시간입니다", False),  # 마크다운 노트 헤더
        ("인 입장에서 승리적 기반을 갖추어야 합니다", False),  # 문장 중간 시작
    ],
)
def test_is_card_worthy(text: str, expected: bool):
    assert is_card_worthy(text) is expected


def test_clean_volume_strips_extension():
    assert clean_volume("천성경.pdf") == "천성경"
    assert clean_volume(" 참부모경.hwpx ") == "참부모경"
    assert clean_volume("말씀선집 100권") == "말씀선집 100권"


def test_suggest_title_truncates_at_60():
    assert suggest_title(GOOD_TEXT) == "참사랑은 직단거리를 갑니다"
    long = "가" * 80 + ". 두 번째 문장입니다."
    title = suggest_title(long)
    assert len(title) == 60 and title.endswith("…")


def test_suggest_speaker_maps_labels():
    assert suggest_speaker("어머님 말씀") == "참어머님"
    assert suggest_speaker("말씀선집") == "말씀선집"  # 판별 불가면 라벨 그대로


# --- 필터 --------------------------------------------------------------------


def test_filter_drops_out_of_range_unworthy_and_missing_chunk_id():
    results = [
        _result("짧다", chunk_id="short"),  # 길이 미달
        _result("가" * 400 + " 입니다.", chunk_id="long"),  # 길이 초과
        _result("종결되지 않은 조각이라서", chunk_id="frag"),  # 카드 부적합
        _result(chunk_id=""),  # chunk_id 없음 = 원문 역추적 불가
        _result(chunk_id="ok"),
    ]
    picked = filter_results(results, min_len=50, max_len=300, limit=10)
    assert [c["chunk_id"] for c in picked] == ["ok"]


def test_filter_dedupes_same_body_across_volumes():
    """같은 말씀이 권·개정본마다 실려 있다. chunk_id 가 달라도 한 번만 보여 준다."""
    same = [
        _result(chunk_id="v1", volume="참어머님 말씀(2017년)"),
        _result(chunk_id="v2", volume="참어머님 말씀(2017년)-수정"),
    ]
    assert len(filter_results(same, min_len=50, max_len=300, limit=10)) == 1


# 본문 중복 제거와 구분하려면 서로 다른 본문이 필요하다.
OTHER_TEXT = (
    "하늘부모님의 뜻은 한 사람의 완성이 아니라 가정의 완성에 있습니다. "
    "그 가정이 모여 종족과 민족과 국가를 이루는 것이 섭리의 순서입니다."
)


def test_filter_dedupes_by_chunk_id_and_respects_limit():
    results = [_result(chunk_id="dup"), _result(chunk_id="dup"), _result(OTHER_TEXT, chunk_id="other")]
    assert len(filter_results(results, min_len=50, max_len=300, limit=10)) == 2
    assert len(filter_results(results, min_len=50, max_len=300, limit=1)) == 1


def test_candidate_carries_source_label_and_suggestions():
    [c] = filter_results([_result()], min_len=50, max_len=300, limit=1)
    assert c["source_label"] == "어머님 말씀"
    assert c["suggested_speaker"] == "참어머님"
    assert c["work_title"] == "천성경"  # 확장자 제거됨
    assert c["char_count"] == len(GOOD_TEXT)


def test_body_is_verbatim_from_corpus():
    """추출형 계약: 본문은 검색 결과 원문과 글자 하나까지 같아야 한다."""
    [c] = filter_results([_result()], min_len=50, max_len=300, limit=1)
    assert c["text"] == GOOD_TEXT
