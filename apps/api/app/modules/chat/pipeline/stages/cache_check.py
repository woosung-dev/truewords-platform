"""CacheCheckStage — Semantic Cache 조회 + 안전 답변 갱신.

Cache hit 시 ctx.cache_hit=True, ctx.cache_response 에 안전 답변 포함된 CacheHit 보유.
service.py 측이 cache_hit 분기로 early return 처리.
"""

from __future__ import annotations

from app.modules.cache.schemas import CacheHit
from app.modules.cache.service import SemanticCacheService
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import is_distress_query
from app.modules.chat.pipeline.state import PipelineState, check_precondition
from app.modules.safety.output_filter import apply_safety_layer


class CacheCheckStage:
    def __init__(self, cache_service: SemanticCacheService | None = None) -> None:
        self.cache_service = cache_service

    async def execute(self, ctx: ChatContext) -> ChatContext:
        check_precondition(self.__class__.__name__, ctx)

        # 멀티턴 — 후속 턴(세션에 기존 메시지 존재)은 문맥 의존 질문일 수 있어
        # 원 질문 임베딩 기준 캐시가 오답 히트 위험 (ContextCache/MeanCache 근거).
        # PoC 정책: 조회 스킵. condensed-query 기준 캐싱은 백로그 (설계 문서 §6).
        # 힘든 마음을 털어놓은 질문도 스킵한다. 비슷한 일반 질문의 답이 상담 권유 없이 나가면 안 된다.
        if ctx.history or is_distress_query(ctx.request.query):
            ctx.pipeline_state = PipelineState.CACHE_CHECKED
            return ctx

        if not self.cache_service or ctx.query_embedding is None:
            ctx.pipeline_state = PipelineState.CACHE_CHECKED
            return ctx

        hit = await self.cache_service.check_cache(
            ctx.query_embedding,
            ctx.request.chatbot_id,
            corpus_updated_at=ctx.corpus_updated_at or None,
            # #11: 맞춤 설정(페르소나)별 캐시 격리. AnswerMode 는 Literal[str],
            # None 은 service 레이어에서 ""로 정규화.
            answer_mode=ctx.request.answer_mode,
            prompt_version=ctx.prompt_version,
        )
        if hit is None:
            ctx.pipeline_state = PipelineState.CACHE_CHECKED
            return ctx

        # 주소는 저장할 때 근거 문단과 대조해 이미 판정했다(여기엔 문단이 없다).
        safe_answer = await apply_safety_layer(hit.answer, skip_address=True)
        ctx.cache_hit = True
        ctx.cache_response = CacheHit(
            question=hit.question,
            answer=safe_answer,
            sources=hit.sources,
            score=hit.score,
            created_at=hit.created_at,
        )
        ctx.pipeline_state = PipelineState.CACHE_HIT_TERMINATED
        return ctx
