"""Query Metadata Extractor — 질문에서 권/날짜/페이지 메타데이터 추출.

L1/L2 출처형 질문(예: "말씀선집 56권에서…", "1975년 9월 22일…")의 검색 정확도를
끌어올리기 위해 검색 전 단계에서 질문을 정규식으로 파싱한다.

추출 대상:
    - volume_num: 말씀선집 권번호 (1~999)
    - year/month/day: 날짜
    - page: 페이지 번호

필터 적용:
    - volume: payload volume 은 파일 이름 원문("말씀선집 207 권.pdf", "말씀선집   056권.pdf")이라
              공백·0 채움이 제각각이다. ``resolve_series_volumes`` 가 실제 이름으로 푼다.
    - date: 11.5% 채워진 + 형식 이질적("1956년 10월 3일", "1956.10.3", "1956-10-3")
            → 본 PR 에서는 보류 (text index 추가 후 후속 PR)
    - page: payload 미저장 → 보류
"""

from __future__ import annotations

import logging
import re

from app.modules.qdrant import RawQdrantClient

logger = logging.getLogger(__name__)

# "말씀선집" 이라는 말이 있을 때만 권 번호로 본다. "3권"·"제3권" 만으로는 다른 책의 권이거나 권 수일 수 있다.
_VOLUME_PATTERN = re.compile(r"말씀선집\s*제?\s*(\d{1,3})\s*권")
# 공백을 지운 volume 이름에서 권 번호를 읽는다("말씀선집 493.pdf" 처럼 '권'이 없는 이름도 있다).
_SERIES_NAME = re.compile(r"말씀선집0*(\d+)")
# 컬렉션의 고유 volume 수(약 660)보다 넉넉한 facet 상한.
_VOLUME_FACET_LIMIT = 5000
# 컬렉션 이름 → {권 번호: [volume 이름]}. 프로세스마다 한 번 읽는다 — 그 뒤 올린 권은 재시작 전까지 필터 없이 검색된다.
_series_volume_cache: dict[str, dict[int, list[str]]] = {}

_DATE_FULL = re.compile(r"(\d{4})\s*년\s*(\d{1,2})\s*월\s*(\d{1,2})\s*일")
_DATE_YEAR = re.compile(r"(\d{4})\s*년")

_PAGE_PATTERNS: list[re.Pattern[str]] = [
    re.compile(r"p\.?\s*(\d+)", re.IGNORECASE),
    re.compile(r"(\d+)\s*쪽"),
    re.compile(r"(\d+)\s*페이지"),
]


def extract_query_metadata(question: str) -> dict[str, int]:
    """질문에서 권/날짜/페이지 정수 메타데이터를 추출.

    Args:
        question: 사용자 질의 텍스트.

    Returns:
        추출된 키만 포함된 dict. 매칭 없으면 빈 dict.
        가능 키: ``volume_num``, ``year``, ``month``, ``day``, ``page`` (모두 int).
    """
    out: dict[str, int] = {}

    if match := _VOLUME_PATTERN.search(question):
        out["volume_num"] = int(match.group(1))

    if match := _DATE_FULL.search(question):
        out["year"] = int(match.group(1))
        out["month"] = int(match.group(2))
        out["day"] = int(match.group(3))
    elif match := _DATE_YEAR.search(question):
        out["year"] = int(match.group(1))

    for pattern in _PAGE_PATTERNS:
        if match := pattern.search(question):
            out["page"] = int(match.group(1))
            break

    return out


def index_series_volumes(volume_names: list[str]) -> dict[int, list[str]]:
    """volume 이름 목록 → {말씀선집 권 번호: [실제 이름]}. 말씀선집이 아닌 이름은 건너뛴다."""
    index: dict[int, list[str]] = {}
    for name in volume_names:
        if match := _SERIES_NAME.match(re.sub(r"\s+", "", name)):
            index.setdefault(int(match.group(1)), []).append(name)
    return index


async def resolve_series_volumes(
    client: RawQdrantClient, collection_name: str, meta: dict[str, int]
) -> list[str] | None:
    """질문에서 뽑은 말씀선집 권 번호를 payload volume 이름으로 푼다.

    권 번호가 없거나, 목록을 못 읽었거나, 그 권이 컬렉션에 없으면 None(제한 없음) —
    0건짜리 필터를 만들지 않는다.
    """
    volume_num = meta.get("volume_num")
    if not volume_num:
        return None
    index = _series_volume_cache.get(collection_name)
    if index is None:
        try:
            hits = await client.facet(collection_name, key="volume", limit=_VOLUME_FACET_LIMIT, exact=True)
        except Exception as exc:
            logger.warning("말씀선집 volume 목록 조회 실패, 권 필터 없이 검색 | error=%s", type(exc).__name__)
            return None
        index = index_series_volumes([str(h.value) for h in hits])
        if not index:
            return None  # 빈 목록은 보관하지 않고 다음 질문에서 다시 읽는다.
        _series_volume_cache[collection_name] = index
    return index.get(volume_num)
