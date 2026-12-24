"""Weighted Search — 소스별 비중 기반 병렬 검색."""

import asyncio
import logging
from dataclasses import dataclass
from time import perf_counter

from app.core.common.gemini import embed_dense_query
from app.core.common.trace import TierRecord, current_trace
from app.modules.pipeline.embedder import embed_sparse_async
from app.modules.qdrant import RawQdrantClient
from app.modules.search.hybrid import SearchResult, hybrid_search
from app.modules.search.merge import merge_unique_results

logger = logging.getLogger(__name__)

# 고르게 찾기(equal_slots)에서 소스마다 가져오는 최대 문단 수.
EQUAL_SLOTS = 20
# 비중 → 배율(비중^0.04). cosine 은 소스끼리 차이가 작아 비중을 그대로 곱하면 비중 큰 소스가 자리를 다 채운다.
# 관리자 화면의 배율 칸(weighted-source-editor.tsx)과 같은 값이어야 한다.
WEIGHT_EXPONENT = 0.04


@dataclass
class WeightedSource:
    """개별 소스 검색 설정.

    Attributes:
        source: 데이터 소스 라벨 (예: ``"A"``, ``"B"``).
        weight: 소스 가중치 (기본 1.0).
        score_threshold: 최소 점수 임계값 — 가중치 곱셈 전 raw score 기준 필터.
    """

    source: str
    weight: float = 1.0
    score_threshold: float = 0.1


@dataclass
class WeightedConfig:
    """Weighted Search 설정.

    Attributes:
        sources: 검색할 소스 목록과 각 소스별 설정.
        equal_slots: True 면 소스마다 ``EQUAL_SLOTS`` 건을 뽑아 질문과의 cosine × 비중 배율로 줄 세운다.
            RRF 점수용인 score_threshold 는 쓰지 않는다.
    """

    sources: list[WeightedSource]
    equal_slots: bool = False


async def weighted_search(
    client: RawQdrantClient,
    query: str,
    config: WeightedConfig,
    top_k: int = 10,
    dense_embedding: list[float] | None = None,
    collection_name: str | None = None,
    volume_filter: list[str] | None = None,
) -> list[SearchResult]:
    """소스별 가중치 기반 병렬 하이브리드 검색.

    1. 임베딩 1회 계산 (dense + sparse)
    2. 모든 소스를 asyncio.gather로 병렬 검색
    3. 각 소스별 score_threshold로 raw score 필터링 (가중치 곱셈 전)
    4. score * (weight / total_weight) 기준 정렬 (SearchResult.score는 raw RRF 유지).
       다중 태그 chunk 가 여러 소스에서 잡히면 한 번만 남긴다 (``merge_unique_results``).
    5. top_k개 반환 (0건이면 빈 리스트, 예외 없음)
    6. 개별 소스 실패 시 로그 + 스킵 (격리)

    ``config.equal_slots`` 면 2~4 를 소스마다 RRF 앞 20건 → cosine × 비중 배율 정렬로 바꾼다.

    Args:
        client: Qdrant 비동기 클라이언트.
        query: 사용자 질의 텍스트.
        config: 소스별 가중치·임계값 설정.
        top_k: 반환할 최대 결과 수.
        dense_embedding: 사전 계산된 dense 벡터 (None이면 내부 계산).
        volume_filter: 이 volume 안에서만 찾는다. None이면 제한 없음.

    Returns:
        가중 점수 기준 정렬된 SearchResult 리스트 (최대 top_k건).
    """
    if not config.sources:
        return []

    # 임베딩 1회 계산
    dense = dense_embedding if dense_embedding is not None else await embed_dense_query(query)
    # rag-trace 훅 — 수집기가 없으면 아래 `if t is not None` 블록은 모두 건너뛴다.
    t = current_trace.get()
    started = perf_counter() if t is not None else 0.0
    sparse = await embed_sparse_async(query)
    if t is not None:
        t.add_span("sparse_embed", "embedding", started)

    # 가중치 정규화
    total_weight = sum(ws.weight for ws in config.sources)
    if total_weight <= 0:
        return []
    weight_map = {ws.source: ws.weight / total_weight for ws in config.sources}
    threshold_map = {ws.source: ws.score_threshold for ws in config.sources}
    if config.equal_slots:
        weight_map = {ws.source: ws.weight**WEIGHT_EXPONENT for ws in config.sources}
        threshold_map = {ws.source: -1.0 for ws in config.sources}  # cosine 최솟값 — 거르지 않는다

    async def _search_source(ws: WeightedSource) -> list[SearchResult]:
        """단일 소스 검색 — 실패 시 빈 리스트 반환 (격리)."""
        try:
            return await hybrid_search(
                client,
                query,
                top_k=EQUAL_SLOTS if config.equal_slots else top_k,
                source_filter=[ws.source],
                volume_filter=volume_filter,
                dense_embedding=dense,
                sparse_embedding=sparse,
                collection_name=collection_name,
                score_by_similarity=config.equal_slots,
            )
        except Exception as e:
            logger.warning(
                "Weighted search source '%s' failed (%s: %s). Skipping.",
                ws.source,
                type(e).__name__,
                e,
            )
            return []

    # 병렬 검색
    per_source_results = await asyncio.gather(*[_search_source(ws) for ws in config.sources])

    # score_threshold 필터 + 병합
    groups: list[tuple[list[str], list[SearchResult]]] = []
    for idx, (ws, results) in enumerate(zip(config.sources, per_source_results, strict=False)):
        threshold = threshold_map[ws.source]
        qualified = [r for r in results if r.score >= threshold]
        if t is not None:
            t.record_tier(
                TierRecord(
                    mode="weighted",
                    tier_idx=idx,
                    sources=[ws.source],
                    threshold=threshold,
                    results=list(results),
                    weight=weight_map.get(ws.source, 0),
                    scored_by_similarity=config.equal_slots,
                )
            )

        # Phase 0: weighted score 분포 로깅 — cutoff 정책 변경 결정 근거.
        # 자세한 배경: docs/dev-log/2026-05-01-cascade-threshold-paths.md
        if results:
            scores = [r.score for r in results]
            logger.info(
                "weighted_score_dist",
                extra={
                    "source": ws.source,
                    "threshold": threshold,
                    "weight_norm": weight_map.get(ws.source, 0),
                    "score_top": scores[0],
                    "score_p50": scores[len(scores) // 2],
                    "score_bottom": scores[-1],
                    "n_results": len(results),
                    "n_qualified": len(qualified),
                },
            )

        groups.append(([ws.source], qualified))

    # 같은 chunk 는 한 번만, 가중 점수 기준 정렬 (raw score 유지)
    all_results = merge_unique_results(groups, weights=weight_map)
    if t is not None:
        t.record_merge(all_results, top_k)
    return all_results[:top_k]
