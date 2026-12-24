"""Hybrid Search — Dense + Sparse RRF 융합 검색.

Qdrant의 Prefetch + FusionQuery(RRF)를 사용하여
dense(의미적 유사도)와 sparse(키워드 매칭) 결과를 융합한다.

raw httpx (HTTP/1.1) 로 Qdrant REST API 직접 호출. qdrant-client SDK 의
HTTP/2 경로가 Cloudflare Tunnel + Cloud Run 환경에서 60초 ConnectTimeout 으로
hang 하는 문제를 회피. (PR #78 진단, docs/dev-log/47 참조)
"""

from dataclasses import dataclass
from time import perf_counter

from pydantic import ValidationError

from app.core.common.gemini import embed_dense_query
from app.core.common.trace import HybridCall, current_trace
from app.core.config import settings
from app.modules.pipeline.chunk_payload import QdrantChunkPayload
from app.modules.pipeline.embedder import embed_sparse_async
from app.modules.qdrant import QdrantPoint, RawQdrantClient
from app.modules.qdrant.filters import (
    build_filter,
    field_match_any,
    fusion_rrf,
    sparse_vector,
)
from app.modules.qdrant.filters import (
    prefetch as build_prefetch,
)


@dataclass
class SearchResult:
    """검색 결과 단일 항목.

    Attributes:
        text: 청크 원문 텍스트.
        volume: 원본 문서 권호 식별자 (예: ``"001"``).
        chunk_index: 문서 내 청크 순번.
        score: RRF fusion 점수 (일반적으로 0.0~0.5 범위).
        source: 데이터 소스 라벨 (예: ``"A"``, ``"L"``).
        rerank_score: Re-ranking 후 점수 (미적용 시 None).
        parent_text: Hierarchical chunk 일 때 자기 parent 의 본문 (LLM 컨텍스트용).
            Recursive/Contextual 청크는 ``""``.
        parent_chunk_index: parent 청크의 글로벌 index. ``-1`` = parent 없음.
    """

    text: str
    volume: str
    chunk_index: int
    score: float
    source: str = ""
    rerank_score: float | None = None
    parent_text: str = ""
    parent_chunk_index: int = -1
    # P0-B 원문보기 모달 fetch 용 Qdrant point id. 빈 문자열은 변환 실패/legacy.
    chunk_id: str = ""
    # payload source 태그 전체 (예: ``("M", "U")``). ``source`` 는 첫 태그만 담는다.
    tags: tuple[str, ...] = ()
    # 여러 카테고리 검색을 합칠 때 이 chunk 를 실제로 찾아 준 카테고리 (merge 단계가 채운다).
    matched_sources: tuple[str, ...] = ()


async def hybrid_search(
    client: RawQdrantClient,
    query: str,
    top_k: int = 10,
    source_filter: list[str] | None = None,
    query_metadata: dict[str, int] | None = None,
    dense_embedding: list[float] | None = None,
    sparse_embedding: tuple[list[int], list[float]] | None = None,
    collection_name: str | None = None,
    volume_filter: list[str] | None = None,
    score_by_similarity: bool = False,
) -> list[SearchResult]:
    """Dense + Sparse RRF 하이브리드 검색.

    Qdrant Prefetch로 dense(50건)·sparse(50건)를 각각 검색한 뒤
    RRF(Reciprocal Rank Fusion)로 융합하여 top_k건을 반환한다.
    임베딩을 외부에서 주입하면 재계산을 스킵하여 레이턴시를 절감한다.

    Args:
        client: ``RawQdrantClient`` (raw httpx, HTTP/1.1).
        query: 사용자 질의 텍스트.
        top_k: 반환할 최대 결과 수.
        source_filter: 데이터 소스 필터 (예: ``["A", "B"]``). None이면 전체 검색.
        volume_filter: 신규 훈독 권리 허용 volume. None은 기존 검색, 빈 목록은 호출 없이 0건.
        query_metadata: ``extract_query_metadata`` 결과 dict. 권번호 등이 추출된
            경우 source filter 와 AND 결합되어 query_filter 에 추가된다.
        dense_embedding: 사전 계산된 dense 벡터 (None이면 내부 계산).
        sparse_embedding: 사전 계산된 (indices, values) 튜플 (None이면 내부 계산).
        score_by_similarity: True 면 RRF 로 고른 top_k 건의 점수를 질문과의 cosine 으로 바꾼다.
            RRF 는 순위 점수라 필터가 다른 검색끼리 비교할 수 없지만 cosine 은 비교할 수 있다.

    Returns:
        RRF 점수 기준 정렬된 SearchResult 리스트 (최대 top_k건).
    """
    from app.modules.search.metadata_extractor import build_metadata_filter_conditions

    if volume_filter == []:
        return []

    dense = dense_embedding if dense_embedding is not None else await embed_dense_query(query)
    # rag-trace 훅 — 수집기가 없으면 아래 `if t is not None` 블록은 모두 건너뛴다.
    t = current_trace.get()
    if sparse_embedding is not None:
        sparse_indices, sparse_values = sparse_embedding
    else:
        started = perf_counter() if t is not None else 0.0
        sparse_indices, sparse_values = await embed_sparse_async(query)
        if t is not None:
            t.add_span("sparse_embed", "embedding", started)

    must_conditions: list[dict] = []
    if volume_filter is not None:
        must_conditions.append(field_match_any("volume", volume_filter))
    if source_filter:
        must_conditions.append(field_match_any("source", source_filter))
    if query_metadata:
        must_conditions.extend(build_metadata_filter_conditions(query_metadata))
    query_filter = build_filter(must=must_conditions) if must_conditions else None

    prefetch_limit = max(50, top_k) if volume_filter is not None else 50
    prefetch_filter = query_filter if volume_filter is not None or score_by_similarity else None
    candidates = [
        build_prefetch(dense, using="dense", limit=prefetch_limit, filter_=prefetch_filter),
        build_prefetch(
            sparse_vector(sparse_indices, sparse_values),
            using="sparse",
            limit=prefetch_limit,
            filter_=prefetch_filter,
        ),
    ]
    final_query: list[float] | dict = fusion_rrf()
    using = None
    if score_by_similarity:
        # RRF 앞 top_k 건을 먼저 고르고, 바깥 dense 질의가 그 안에서만 cosine 점수를 매긴다.
        candidates = [{"prefetch": candidates, "query": final_query, "limit": top_k}]
        final_query, using = dense, "dense"

    started = perf_counter() if t is not None else 0.0
    try:
        points = await client.query_points(
            collection_name=collection_name or settings.collection_name,
            query=final_query,
            using=using,
            prefetch=candidates,
            query_filter=query_filter,
            limit=top_k,
        )
    except BaseException as exc:
        # rag-trace: 취소(예산 초과)·오류로 끝난 Qdrant 호출도 워터폴에 남긴다.
        if t is not None:
            t.record_failed_call(
                "qdrant.hybrid_query",
                "retrieval",
                started,
                exc,
                input={"source_filter": source_filter, "query_filter": query_filter},
            )
        raise

    results = [point_to_search_result(point) for point in points]
    if t is not None:
        t.record_hybrid(
            HybridCall(
                collection=collection_name or settings.collection_name,
                source_filter=list(source_filter) if source_filter else None,
                query_filter=query_filter,
                prefetch_limit=prefetch_limit,
                dense=dense,
                sparse=(sparse_indices, sparse_values),
                results=results,
            ),
            started,
        )
    return results


def _normalize_source(raw: object) -> str:
    """Qdrant payload 의 source(list) 를 다운스트림용 단일 문자열로 정규화."""
    if isinstance(raw, list):
        return raw[0] if raw else ""
    if isinstance(raw, str):
        return raw
    return ""


def _source_tags(raw: object) -> tuple[str, ...]:
    """Qdrant payload 의 source 를 태그 튜플로 정규화 (다중 태그 유지)."""
    if isinstance(raw, list):
        return tuple(s for s in raw if isinstance(s, str))
    if isinstance(raw, str) and raw:
        return (raw,)
    return ()


def point_to_search_result(point: QdrantPoint) -> "SearchResult":
    """Qdrant point.payload → SearchResult 변환.

    R3 PoC: v1 (QdrantChunkPayload) 우선 파싱, 실패 시 v0 legacy dict 인덱싱
    fallback. 자연 마이그레이션 (강제 재적재 0건) 을 위함.
    """
    raw = point.payload or {}
    try:
        cp = QdrantChunkPayload.model_validate(raw)
        text = cp.text
        volume = cp.volume
        chunk_index = cp.chunk_index
        source_list: object = cp.source
    except ValidationError:
        text = raw.get("text", "")
        volume = raw.get("volume", "")
        chunk_index = raw.get("chunk_index", 0)
        source_list = raw.get("source")
    # Hierarchical extra 필드는 QdrantChunkPayload 가 ignore 하므로 raw dict 에서 직접 읽음.
    parent_text = raw.get("parent_text", "") or ""
    parent_chunk_index = raw.get("parent_chunk_index", -1)
    if not isinstance(parent_chunk_index, int):
        parent_chunk_index = -1
    return SearchResult(
        text=text,
        volume=volume,
        chunk_index=chunk_index,
        score=point.score,
        source=_normalize_source(source_list),
        parent_text=parent_text,
        parent_chunk_index=parent_chunk_index,
        chunk_id=str(point.id),
        tags=_source_tags(source_list),
    )
