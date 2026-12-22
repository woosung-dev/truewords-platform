"""Qdrant 적재 — 배치 임베딩 + 청크 레벨 체크포인트.

청크 리스트를 받아 dense/sparse 임베딩 후 Qdrant에 upsert한다.
429 발생 시 지수 백오프(90→180초)로 재시도한다.
재업로드를 통한 청크 레벨 체크포인트 재개를 지원한다.

raw httpx (HTTP/1.1, sync) 사용 — qdrant-client SDK HTTP/2 hang 회피
(PR #78 진단, docs/dev-log/47 참조). admin _process_file 이 sync 컨텍스트(thread)에서
호출하므로 sync httpx.Client 직접 사용.
"""

from __future__ import annotations

import logging
import math
import time
import uuid
from collections.abc import Callable

import httpx
from google import genai
from google.genai import errors as genai_errors

from app.core.config import settings
from app.modules.pipeline.chunk_payload import QdrantChunkPayload
from app.modules.pipeline.chunker import Chunk
from app.modules.pipeline.embedder import MAX_TEXTS_PER_BATCH, embed_dense_batch, embed_sparse_batch

logger = logging.getLogger(__name__)

# Qdrant upsert 배치 크기
_UPSERT_BATCH_SIZE = 50

# Qdrant 적재 timeout — cold start 흡수 + 대용량 batch 안전.
_INGEST_TIMEOUT = httpx.Timeout(60.0, connect=10.0)


def _qdrant_headers() -> dict[str, str]:
    api_key = settings.qdrant_api_key.get_secret_value() if settings.qdrant_api_key else ""
    return {"api-key": api_key, "Content-Type": "application/json"}


def _qdrant_base() -> str:
    return settings.qdrant_url.rstrip("/")


def _sync_upsert(collection_name: str, points: list[dict]) -> None:
    """raw httpx (HTTP/1.1, sync) Qdrant upsert. SDK HTTP/2 hang 회피."""
    with httpx.Client(http2=False, timeout=_INGEST_TIMEOUT) as client:
        resp = client.put(
            f"{_qdrant_base()}/collections/{collection_name}/points?wait=true",
            headers=_qdrant_headers(),
            json={"points": points},
        )
        resp.raise_for_status()


# Facet API / payload filter 가 사용하는 keyword 인덱스 — 한 번 생성되면 멱등.
# (qdrant 가 이미 있는 인덱스 PUT 도 200 OK 로 응답)
_REQUIRED_PAYLOAD_INDEXES = ("source", "volume")


def _ensure_payload_indexes(collection_name: str) -> None:
    """Qdrant payload index 멱등 보장 — admin facet (category-stats / volumes) 활성화.

    적재 시작 직전에 1회 PUT 호출. 인덱스 미존재 시에만 실제 생성, 이미 있으면
    빠른 no-op. 실패해도 적재 자체는 진행 (warning 만 로그).
    """
    base = _qdrant_base()
    with httpx.Client(http2=False, timeout=_INGEST_TIMEOUT) as client:
        for field in _REQUIRED_PAYLOAD_INDEXES:
            try:
                resp = client.put(
                    f"{base}/collections/{collection_name}/index?wait=true",
                    headers=_qdrant_headers(),
                    json={"field_name": field, "field_schema": "keyword"},
                )
                if resp.status_code != 200:
                    logger.warning(
                        "Qdrant payload index '%s' on '%s' 생성 실패 (status=%d): %s",
                        field,
                        collection_name,
                        resp.status_code,
                        resp.text[:200],
                    )
            except Exception as exc:
                logger.warning(
                    "Qdrant payload index '%s' on '%s' 생성 예외: %s — 적재 진행",
                    field,
                    collection_name,
                    exc,
                )


def sync_delete_by_filter(collection_name: str, filter_dict: dict) -> None:
    """raw httpx (HTTP/1.1, sync) Qdrant delete by filter. SDK HTTP/2 hang 회피."""
    with httpx.Client(http2=False, timeout=_INGEST_TIMEOUT) as client:
        resp = client.post(
            f"{_qdrant_base()}/collections/{collection_name}/points/delete?wait=true",
            headers=_qdrant_headers(),
            json={"filter": filter_dict},
        )
        resp.raise_for_status()


def _build_text_for_embedding(chunk: Chunk) -> str:
    """Anthropic Contextual Retrieval prefix가 있으면 prepend, 없으면 원문만 (옵션 B)."""
    if chunk.prefix_text:
        return f"{chunk.prefix_text}\n\n{chunk.text}"
    return chunk.text


def _embed_batch_with_retry(texts: list[str], title: str = "", client: genai.Client | None = None) -> list[list[float]]:
    """배치 dense 임베딩 + 429 지수 백오프 (90→180→360초, 최대 3회).

    SDK 내부 retry에서 429를 제외했으므로 여기서 직접 제어한다.

    audit 2차 R-2 (2026-05-15, Codex E P1 10/10): 기존 ``max_retries=2`` 가 docstring
    + 로그의 "3회" 와 drift. 실제 시도는 2회 (0,1), 마지막은 fail 처리. fix: 3회 시도
    (0,1,2) 로 정정해 docstring 과 일치 + 429 회복성 강화. wait pattern 90→180→360.

    Args:
        texts: 임베딩할 텍스트 리스트.
        title: Gemini 임베딩 품질 향상용 문서 제목.
        client: 관리자 외부 키 클라이언트. None 이면 서버 기본 키.

    Returns:
        각 텍스트에 대응하는 dense 벡터 리스트.

    Raises:
        google.genai.errors.ClientError: 429 외 API 에러 또는 3회 재시도 소진.
    """
    base_wait = getattr(settings, "retry_base_wait", 90.0)
    max_retries = 3

    for attempt in range(max_retries):
        try:
            return embed_dense_batch(texts, title=title, client=client)
        except genai_errors.ClientError as e:
            if e.code != 429:
                raise

            api_message = str(e)

            if attempt < max_retries - 1:
                wait = base_wait * (2**attempt)
                logger.warning(
                    "Rate limit 429 — %.0f초 대기 (시도 %d/%d)\n  API 원본 에러: %s",
                    wait,
                    attempt + 1,
                    max_retries,
                    api_message,
                )
                time.sleep(wait)
            else:
                logger.error(
                    "Rate limit %d회 연속 실패 — 파이프라인 중단.\n"
                    "  API 원본 에러: %s\n"
                    "  → 에러 메시지를 확인하여 RPM/RPD/TPM 중 어디에 걸렸는지 판단하세요.",
                    max_retries,
                    api_message,
                )
                raise
    raise RuntimeError(f"배치 임베딩 실패: {max_retries}회 재시도 소진")


def ingest_chunks(
    collection_name: str,
    chunks: list[Chunk],
    start_chunk: int = 0,
    title: str = "",
    on_progress: Callable[[int], None] | None = None,
    payload_sources: list[str] | None = None,
    client: genai.Client | None = None,
) -> dict:
    """청크를 배치 임베딩 후 Qdrant에 upsert — 청크 레벨 체크포인트 지원.

    동적 배치(글자 수 기준)로 묶어 dense + sparse 임베딩을 수행하고,
    ``_UPSERT_BATCH_SIZE`` 단위로 Qdrant에 upsert한다.
    429 발생 시 재시도하며, 3회 소진 시 부분 완료로 처리한다.

    Args:
        collection_name: 적재 대상 Qdrant 컬렉션명.
        chunks: 적재할 Chunk 리스트.
        start_chunk: 재개 시작 인덱스 (0이면 처음부터).
        title: Gemini 임베딩 품질 향상용 문서 제목.
        on_progress: upsert 성공 시 누적 처리 청크 수(abs_batch_end)를 전달받는 콜백.
            None이면 체크포인트 저장을 생략한다.
        payload_sources: 모든 청크에 적용할 source 리스트. None이면 chunk.source를
            그대로 사용. 재업로드 merge 모드에서 기존 ∪ 신규 source를 미리 계산해
            전달한다. ADR-30 참조.
        client: 관리자 외부 키 클라이언트. None 이면 서버 기본 키로 임베딩한다.

    Returns:
        dict: chunk_count, total_chunks, elapsed_sec, is_partial.
    """
    if not chunks:
        return {"chunk_count": 0, "total_chunks": 0, "elapsed_sec": 0.0, "is_partial": False}

    # admin facet (category-stats / volumes) 가 사용하는 payload keyword 인덱스
    # — 멱등 보장. 신규 컬렉션 첫 적재 시 자동 생성, 이미 있으면 no-op.
    _ensure_payload_indexes(collection_name)

    total = len(chunks)

    # start_chunk부터 슬라이스 (이미 완료된 청크 건너뜀)
    effective_chunks = chunks[start_chunk:]
    effective_total = len(effective_chunks)

    if effective_total == 0:
        logger.info("모든 청크 이미 적재됨 (start_chunk=%d, total=%d)", start_chunk, total)
        return {"chunk_count": 0, "total_chunks": 0, "elapsed_sec": 0.0, "is_partial": False}

    max_chars: int = settings.embed_max_chars_per_batch or 31000
    batch_sleep: float = settings.embed_batch_sleep or 60.0
    total_chars = sum(len(c.text) for c in effective_chunks)
    estimated_batches = max(1, math.ceil(total_chars / max_chars))

    start = time.monotonic()
    points: list[dict] = []

    logger.info(
        "임베딩 시작 — 배치 간 %.0f초 대기, 동적 배치(상한 %d자), 예상 배치: %d개, 잔여 텍스트: %d개 (start_chunk=%d)",
        batch_sleep,
        max_chars,
        estimated_batches,
        effective_total,
        start_chunk,
    )

    idx = 0
    batch_num = 0

    while idx < effective_total:
        # 배치 빌더: 글자 수 합계와 텍스트 수 모두 제한
        batch_chunks: list[Chunk] = []
        batch_chars = 0
        while idx < effective_total:
            chunk_len = len(effective_chunks[idx].text)
            if batch_chunks and (batch_chars + chunk_len > max_chars or len(batch_chunks) >= MAX_TEXTS_PER_BATCH):
                break
            batch_chunks.append(effective_chunks[idx])
            batch_chars += chunk_len
            idx += 1

        batch_texts = [_build_text_for_embedding(c) for c in batch_chunks]
        abs_batch_end = start_chunk + idx
        batch_num += 1

        # Dense 임베딩 (429 시 3회 재시도, 소진 시 부분 완료)
        try:
            dense_vectors = _embed_batch_with_retry(batch_texts, title=title, client=client)
        except genai_errors.ClientError, RuntimeError:
            logger.warning("임베딩 실패로 중단 — 여기까지 처리 후 부분 완료 처리")
            idx -= len(batch_chunks)  # 실패한 배치 롤백
            break

        # Sparse 임베딩 (로컬 CPU, API 호출 없음)
        sparse_results = embed_sparse_batch(batch_texts)

        for i, chunk in enumerate(batch_chunks):
            sparse_indices, sparse_values = sparse_results[i]
            chunk_key = f"{chunk.volume}:{chunk.chunk_index}"
            point_id = str(uuid.uuid5(uuid.NAMESPACE_URL, chunk_key))
            if payload_sources is not None:
                source_list = payload_sources
            else:
                source_list = chunk.source if isinstance(chunk.source, list) else [chunk.source] if chunk.source else []
            payload = QdrantChunkPayload(
                text=chunk.text,
                volume=chunk.volume,
                chunk_index=chunk.chunk_index,
                source=source_list,
                title=chunk.title,
                date=chunk.date,
            ).model_dump()
            # Hierarchical (Parent-Child) extra 필드 — QdrantChunkPayload 는
            # extra="ignore" 라 schema 변경 없이 dict 머지로 적재.
            if chunk.parent_text:
                payload["parent_text"] = chunk.parent_text
                payload["parent_chunk_index"] = chunk.parent_chunk_index
                payload["chunk_type"] = "child"
            # Phase 3 dev-log 53 권고 — book_series 분리 (같은 volume "001" 도
            # 다른 책일 수 있음). 빈 문자열이면 미적용.
            if chunk.book_series:
                payload["book_series"] = chunk.book_series
            points.append(
                {
                    "id": point_id,
                    "vector": {
                        "dense": dense_vectors[i],
                        "sparse": {
                            "indices": sparse_indices,
                            "values": sparse_values,
                        },
                    },
                    "payload": payload,
                }
            )

        # Qdrant upsert (충분히 쌓이면 flush)
        if len(points) >= _UPSERT_BATCH_SIZE:
            _sync_upsert(collection_name, points)
            logger.info(
                "  [%d/%d] 청크 적재 중... (배치 %d: %d청크/%d자)",
                abs_batch_end,
                total,
                batch_num,
                len(batch_chunks),
                batch_chars,
            )
            points = []

            # 체크포인트 저장 (upsert 성공 후에만)
            if on_progress:
                on_progress(abs_batch_end)

        # RPM/TPM 방어: .env EMBED_BATCH_SLEEP 으로 제어
        time.sleep(batch_sleep)

    # 남은 points flush
    processed_count = idx
    if points:
        _sync_upsert(collection_name, points)
        abs_flushed = start_chunk + processed_count
        logger.info("  [%d/%d] 청크 적재 완료", abs_flushed, total)
        if on_progress:
            on_progress(abs_flushed)

    elapsed = time.monotonic() - start
    is_partial = processed_count < effective_total
    logger.info(
        "인제스트 %s: %d/%d청크, %.1f초",
        "부분 완료 (API 한도)" if is_partial else "완료",
        processed_count,
        effective_total,
        elapsed,
    )
    return {
        "chunk_count": processed_count,
        "total_chunks": effective_total,
        "elapsed_sec": round(elapsed, 2),
        "is_partial": is_partial,
    }
