"""Query Metadata Extractor 테스트.

질문에서 권/날짜/페이지를 정규식으로 추출하고,
말씀선집 권 번호를 실제 payload volume 이름으로 푸는 로직을 검증한다.
"""

from unittest.mock import AsyncMock

import pytest

from app.modules.qdrant import FacetHit
from app.modules.search import metadata_extractor
from app.modules.search.metadata_extractor import (
    extract_query_metadata,
    index_series_volumes,
    resolve_series_volumes,
)

# --- extract_query_metadata: 권번호 ---


def test_extract_volume_malssum_prefix():
    """'말씀선집 56권' 패턴."""
    meta = extract_query_metadata("말씀선집 56권에서 축복가정에 대해 어떻게 말씀하셨나요?")
    assert meta == {"volume_num": 56}


def test_extract_volume_malssum_prefix_with_je():
    """'말씀선집 제56권' 패턴."""
    meta = extract_query_metadata("말씀선집 제56권 첫 장의 내용은?")
    assert meta == {"volume_num": 56}


@pytest.mark.parametrize(
    "question", ["제3권에서 가정맹세 관련 말씀", "56권에서 알려주세요", "책 3권만 추천해 주세요", "말씀정선집 5권 내용"]
)
def test_extract_volume_requires_series_word(question):
    """'말씀선집' 이라는 말이 없으면 권 번호로 보지 않는다 — 다른 책의 권이거나 권 수일 수 있다."""
    assert extract_query_metadata(question) == {}


def test_extract_volume_three_digit():
    """3자리 권번호."""
    meta = extract_query_metadata("말씀선집 200권 내용")
    assert meta == {"volume_num": 200}


def test_extract_volume_one_digit():
    """1자리 권번호."""
    meta = extract_query_metadata("말씀선집 5권에서 알려주세요")
    assert meta == {"volume_num": 5}


def test_extract_volume_with_spaces():
    """공백 변형 허용."""
    meta = extract_query_metadata("말씀선집  제 56 권")
    assert meta == {"volume_num": 56}


def test_extract_volume_priority_malssum_first():
    """'말씀선집 56권 ... 100권' — 먼저 매칭된 명시 패턴이 우선."""
    meta = extract_query_metadata("말씀선집 56권에서 100권까지 비교")
    assert meta["volume_num"] == 56


# --- extract_query_metadata: 날짜 ---


def test_extract_date_full():
    """'YYYY년 MM월 DD일' 전체 패턴."""
    meta = extract_query_metadata("1975년 9월 22일 말씀")
    assert meta == {"year": 1975, "month": 9, "day": 22}


def test_extract_date_year_only():
    """연도만 추출."""
    meta = extract_query_metadata("1975년에 무슨 말씀을 하셨나요?")
    assert meta == {"year": 1975}


def test_extract_date_full_priority_over_year():
    """전체 날짜 패턴이 연도-only 패턴보다 우선."""
    meta = extract_query_metadata("1975년 9월 22일과 1980년 비교")
    assert meta == {"year": 1975, "month": 9, "day": 22}


# --- extract_query_metadata: 페이지 ---


def test_extract_page_p_prefix():
    """'p.123' 패턴."""
    meta = extract_query_metadata("p.123 의 내용")
    assert meta["page"] == 123


def test_extract_page_p_uppercase():
    """'P.123' 대문자 패턴."""
    meta = extract_query_metadata("P.123 내용")
    assert meta["page"] == 123


def test_extract_page_jjok():
    """'123쪽' 패턴."""
    meta = extract_query_metadata("123쪽에 어떤 말씀이?")
    assert meta["page"] == 123


def test_extract_page_korean():
    """'123페이지' 패턴."""
    meta = extract_query_metadata("123 페이지 인용해주세요")
    assert meta["page"] == 123


# --- extract_query_metadata: 복합 / 비명시 ---


def test_extract_combined():
    """권 + 날짜 + 페이지 동시 추출."""
    meta = extract_query_metadata("말씀선집 56권 1975년 9월 22일 p.123 내용")
    assert meta == {
        "volume_num": 56,
        "year": 1975,
        "month": 9,
        "day": 22,
        "page": 123,
    }


def test_extract_no_metadata_returns_empty():
    """메타데이터 없는 질문은 빈 dict."""
    meta = extract_query_metadata("축복가정의 의미는 무엇인가요?")
    assert meta == {}


def test_extract_empty_string():
    """빈 문자열은 빈 dict."""
    assert extract_query_metadata("") == {}


# --- resolve_series_volumes: 권 번호 → payload volume 이름 ---

_NAMES = [
    "말씀선집 207 권.pdf",
    "말씀선집   056권.pdf",
    "말씀선집 493.pdf",
    "참어머님 말씀정선집 3권.pdf",
    "천성경.pdf",
]


def _client(names=(), error=None) -> AsyncMock:
    client = AsyncMock()
    client.facet = AsyncMock(return_value=[FacetHit(value=n, count=1) for n in names], side_effect=error)
    return client


@pytest.fixture(autouse=True)
def _clear_volume_cache():
    metadata_extractor._series_volume_cache.clear()
    yield
    metadata_extractor._series_volume_cache.clear()


def test_index_series_volumes_normalizes_spacing_and_zero_padding():
    """공백·0 채움·'권' 유무가 달라도 같은 권 번호로 읽고, 말씀선집이 아닌 책은 뺀다."""
    assert index_series_volumes(_NAMES) == {
        207: ["말씀선집 207 권.pdf"],
        56: ["말씀선집   056권.pdf"],
        493: ["말씀선집 493.pdf"],
    }


async def test_resolve_series_volumes_maps_number_to_real_name_and_reads_list_once():
    client = _client(_NAMES)
    assert await resolve_series_volumes(client, "c", {"volume_num": 56}) == ["말씀선집   056권.pdf"]
    assert await resolve_series_volumes(client, "c", {"volume_num": 207}) == ["말씀선집 207 권.pdf"]
    client.facet.assert_awaited_once()


async def test_resolve_series_volumes_without_number_skips_lookup():
    client = _client(_NAMES)
    assert await resolve_series_volumes(client, "c", {"year": 1975}) is None
    client.facet.assert_not_awaited()


async def test_resolve_series_volumes_unknown_number_means_no_filter():
    assert await resolve_series_volumes(_client(_NAMES), "c", {"volume_num": 999}) is None


@pytest.mark.parametrize("failing", [_client(error=RuntimeError("qdrant down")), _client()])
async def test_resolve_series_volumes_does_not_keep_failed_or_empty_list(failing):
    """목록을 못 읽거나 비어 있으면 필터 없이 가고, 다음 질문에서 다시 읽는다."""
    assert await resolve_series_volumes(failing, "c", {"volume_num": 56}) is None
    assert await resolve_series_volumes(_client(_NAMES), "c", {"volume_num": 56}) == ["말씀선집   056권.pdf"]
