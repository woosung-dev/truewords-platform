"""Weighted Search — 소스별 비중 기반 병렬 검색."""

import asyncio
import logging
from collections.abc import Iterable
from dataclasses import dataclass, replace
from time import perf_counter

from app.core.common.gemini import embed_dense_query
from app.core.common.trace import TierRecord, current_trace
from app.modules.pipeline.embedder import embed_sparse_async
from app.modules.qdrant import RawQdrantClient
from app.modules.search.hybrid import SearchResult, hybrid_search, search_branches
from app.modules.search.merge import merge_unique_results

logger = logging.getLogger(__name__)

# 고르게 찾기(equal_slots)에서 소스마다 남기는 최대 문단 수.
EQUAL_SLOTS = 20
# 고르게 찾기의 RRF 상수. 작을수록 상위 등수에 점수가 몰린다. Qdrant 내장 RRF(2)와 다르다.
EQUAL_SLOTS_RRF_K = 60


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
        equal_slots: True 면 소스마다 ``EQUAL_SLOTS`` 건만 남기고, 남은 문단 전체의 뜻·낱말 등수로 다시
            줄 세워 비중을 곱한다(``_equal_slots_search``). Qdrant RRF 점수용인 score_threshold 는 쓰지 않는다.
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

    ``config.equal_slots`` 면 2~4 를 ``_equal_slots_search`` 로 바꾼다.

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
    if config.equal_slots:
        return await _equal_slots_search(
            client,
            config.sources,
            top_k,
            dense_embedding=dense,
            sparse_embedding=sparse,
            collection_name=collection_name,
            volume_filter=volume_filter,
        )
    weight_map = {ws.source: ws.weight / total_weight for ws in config.sources}
    threshold_map = {ws.source: ws.score_threshold for ws in config.sources}

    async def _search_source(ws: WeightedSource) -> list[SearchResult]:
        """단일 소스 검색 — 실패 시 빈 리스트 반환 (격리)."""
        try:
            return await hybrid_search(
                client,
                query,
                top_k=top_k,
                source_filter=[ws.source],
                volume_filter=volume_filter,
                dense_embedding=dense,
                sparse_embedding=sparse,
                collection_name=collection_name,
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


def _rrf_scores(rankings: Iterable[Iterable[str]]) -> dict[str, float]:
    """chunk_id 순위 목록들의 RRF 점수. 앞 목록에 먼저 나온 순서를 지켜 동점이면 그 순서가 남는다."""
    scores: dict[str, float] = {}
    for ranking in rankings:
        for rank, chunk_id in enumerate(ranking, 1):
            scores[chunk_id] = scores.get(chunk_id, 0.0) + 1 / (EQUAL_SLOTS_RRF_K + rank)
    return scores


async def _equal_slots_search(
    client: RawQdrantClient,
    sources: list[WeightedSource],
    top_k: int,
    *,
    dense_embedding: list[float],
    sparse_embedding: tuple[list[int], list[float]],
    collection_name: str | None,
    volume_filter: list[str] | None,
) -> list[SearchResult]:
    """소스마다 최대 ``EQUAL_SLOTS`` 건만 남긴 뒤 전체를 한 번에 줄 세운다.

    1. 소스 안에서 뜻·낱말 등수의 RRF 로 앞 ``EQUAL_SLOTS`` 건을 남긴다.
    2. 남은 문단을 모아 뜻 점수·낱말 점수 등수를 새로 매기고 RRF 점수를 다시 구한다.
    3. 비중을 곱해 정렬한다. 여러 소스에 속한 문단은 설정된 소스 중 가장 큰 비중을 쓴다.
       동점이면 비중을 곱하기 전 점수가 높은 쪽, 그래도 같으면 뜻 검색 순서가 앞선다.
       SearchResult.score 는 비중을 곱하기 전 값이다.
    """

    async def _branches(source: str) -> tuple[list[SearchResult], list[SearchResult]]:
        try:
            return await search_branches(
                client,
                source_filter=[source],
                dense_embedding=dense_embedding,
                sparse_embedding=sparse_embedding,
                collection_name=collection_name,
                volume_filter=volume_filter,
            )
        except Exception as e:
            logger.warning("Equal slots source '%s' failed (%s: %s). Skipping.", source, type(e).__name__, e)
            return [], []

    per_source = await asyncio.gather(*[_branches(ws.source) for ws in sources])

    t = current_trace.get()
    chunks: dict[str, SearchResult] = {}
    matched: dict[str, set[str]] = {}
    # 갈래(뜻·낱말)별 chunk_id → 점수. 그 갈래 검색에 잡힌 문단만 들어간다.
    branch_scores: tuple[dict[str, float], dict[str, float]] = ({}, {})
    for idx, (ws, branches) in enumerate(zip(sources, per_source, strict=True)):
        found = {r.chunk_id: r for branch in branches for r in branch}
        fused = _rrf_scores([r.chunk_id for r in branch] for branch in branches)
        kept = sorted(fused, key=lambda cid: -fused[cid])[:EQUAL_SLOTS]
        for cid in kept:
            chunks.setdefault(cid, found[cid])
            matched.setdefault(cid, set()).add(ws.source)
        for scores, branch in zip(branch_scores, branches, strict=True):
            scores.update({r.chunk_id: r.score for r in branch})
        if t is not None:
            t.record_tier(
                TierRecord(
                    mode="weighted",
                    tier_idx=idx,
                    sources=[ws.source],
                    threshold=0.0,
                    results=[replace(found[cid], score=fused[cid]) for cid in kept],
                    weight=ws.weight,
                    scored_in_app=True,
                )
            )

    final = _rrf_scores(
        sorted((cid for cid in scores if cid in chunks), key=lambda cid: -scores[cid]) for scores in branch_scores
    )
    weights = {ws.source: ws.weight for ws in sources}

    def _weighted_score(cid: str) -> float:
        return final[cid] * max(weights[s] for s in {*chunks[cid].tags, *matched[cid]} if s in weights)

    ranked = [
        replace(
            chunks[cid],
            score=final[cid],
            matched_sources=tuple(s for s in weights if s in matched[cid]),
        )
        for cid in sorted(final, key=lambda cid: (-_weighted_score(cid), -final[cid]))
    ]
    if t is not None:
        t.record_merge(ranked, top_k)
    return ranked[:top_k]
