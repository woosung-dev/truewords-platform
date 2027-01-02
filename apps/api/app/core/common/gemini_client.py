"""Gemini 클라이언트 싱글턴 팩토리 (§13.1 S1).

3곳(common/gemini.py, pipeline/embedder.py, pipeline/batch_embedder.py) 에 분산된
`genai.Client(...)` 초기화를 한 팩토리로 일원화. retry 정책만 flag 로 분기.

retry 정책 선택:
- `retry_429=True` (기본): SDK 기본 재시도 정책. 429 포함 모든 retriable 에러 자동 재시도.
  common/gemini.py (chat 생성, 쿼리 임베딩) 및 batch_embedder.py (Batch API) 에서 사용.
- `retry_429=False`: 429 제외 + 5xx/408 만 3회 재시도. pipeline/embedder.py (대규모
  문서 임베딩 적재) 에서 사용 — ingestor.py 가 RPD/RPM 카운터로 429 를 직접 제어하므로
  SDK 의 이중 재시도를 막음.

실측(dev-log 25): google-genai 1.68 HttpRetryOptions 필드명은 `attempts`. Pydantic V2.
"""

from __future__ import annotations

from functools import lru_cache

from google import genai
from google.genai import types

from app.core.config import settings


def _build_restricted_http_options() -> types.HttpOptions:
    """embedder.py 패턴: 429 제외 + 5xx/408 만 3회 재시도."""
    return types.HttpOptions(
        api_version="v1beta",  # 지금 기본값. SDK 가 기본을 바꿔도 같은 주소로 부른다
        retry_options=types.HttpRetryOptions(
            attempts=3,
            initial_delay=1.0,
            max_delay=10.0,
            # 429 의도적 제외 — rate limit 은 ingestor.py 에서 제어
            http_status_codes=[408, 500, 502, 503, 504],
        ),
    )


def _build_chat_http_options() -> types.HttpOptions:
    """chat 생성용: 429 포함 + 408/5xx 명시 재시도.

    audit 2차 R-1 (2026-05-15, Codex E P1 9/10): 기존 ``retry_429=True`` 분기가
    ``http_options=None`` 로 SDK 기본 동작에 전적으로 의존 → 429/408/5xx/timeout
    보장 범위가 코드/테스트에서 검증되지 않음. 명시적으로 retry status code 를
    선언해 SDK upgrade 시 silent regression 방지.
    """
    return types.HttpOptions(
        api_version="v1beta",  # 지금 기본값. SDK 가 기본을 바꿔도 같은 주소로 부른다
        retry_options=types.HttpRetryOptions(
            attempts=3,
            initial_delay=1.0,
            max_delay=10.0,
            # chat 은 429 포함 — rate limit 외부 제어 없음. 408/5xx 모든 transient
            # 명시. 504 (gateway timeout) 까지 재시도해 Cloud Run / GFE 일시
            # 흔들림 흡수.
            http_status_codes=[408, 429, 500, 502, 503, 504],
        ),
    )


@lru_cache(maxsize=2)
def get_client(*, retry_429: bool = True) -> genai.Client:
    """Gemini 클라이언트 싱글턴 팩토리.

    per-process 캐시 (process-wide, stateless, thread-safe). retry_429 값별로 1 인스턴스씩.

    audit 2차 R-1: True 분기도 명시적 ``_build_chat_http_options()`` 사용. 기존엔
    ``None`` → SDK 기본 의존. 본 fix 후엔 retry status code 가 코드 truth 가 됨.
    """
    http_options: types.HttpOptions | None
    if retry_429:
        http_options = _build_chat_http_options()
    else:
        http_options = _build_restricted_http_options()

    return genai.Client(
        api_key=settings.gemini_api_key.get_secret_value(),
        http_options=http_options,
    )


@lru_cache(maxsize=1)
def get_helium_client() -> genai.Client:
    """답 쓰기 전용 유료 키(GEMINI_HELIUM_API_KEY) 클라이언트. 재시도 정책은 chat 과 같다."""
    if not settings.gemini_helium_api_key:
        raise RuntimeError("GEMINI_HELIUM_API_KEY 가 없다")
    return genai.Client(
        api_key=settings.gemini_helium_api_key.get_secret_value(),
        http_options=_build_chat_http_options(),
    )


def build_ingest_client(api_key: str) -> genai.Client:
    """관리자가 업로드 한 건에 넣은 외부 키로 적재용 클라이언트를 만든다.

    키가 요청마다 다르므로 캐시하지 않는다. 재시도 정책은 적재용(429 제외)과 같다.
    """
    return genai.Client(api_key=api_key, http_options=_build_restricted_http_options())


def clear_cache() -> None:
    """테스트/리로드 용. 일반 코드에서 호출 지양."""
    get_client.cache_clear()
    get_helium_client.cache_clear()
