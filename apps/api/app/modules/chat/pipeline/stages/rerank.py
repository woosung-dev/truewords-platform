"""RerankStage — Gemini LLM Re-ranking. intent 별 top_k·고르는 기준 분기."""

from __future__ import annotations

import time

from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import is_distress_query
from app.modules.chat.pipeline.state import PipelineState, check_precondition
from app.modules.search.intent_classifier import CARE_INTENTS, rerank_top_k_for
from app.modules.search.reranker import rerank


class RerankStage:
    async def execute(self, ctx: ChatContext) -> ChatContext:
        check_precondition(self.__class__.__name__, ctx)
        if ctx.runtime_config and ctx.runtime_config.retrieval.rerank_enabled and ctx.results:
            top_k = rerank_top_k_for(ctx.intent)
            # 분류가 놓쳐도 힘든 마음 낱말이 있으면 같은 기준으로 고른다.
            care = ctx.intent in CARE_INTENTS or is_distress_query(ctx.request.query)
            # "그럼 어떻게?" 같은 후속 질문은 문맥이 없어 앞 대화를 풀어 쓴 질문으로 고른다. 첫 질문은 원문 그대로다.
            query = ctx.search_query if ctx.history and ctx.search_query else ctx.request.query
            start = time.monotonic()
            ctx.results = await rerank(query, ctx.results, top_k=top_k, care=care)
            ctx.rerank_latency_ms = int((time.monotonic() - start) * 1000)
            ctx.reranked = any(r.rerank_score is not None for r in ctx.results)
        else:
            ctx.results = ctx.results[:10]
        ctx.pipeline_state = PipelineState.RERANKED
        return ctx
