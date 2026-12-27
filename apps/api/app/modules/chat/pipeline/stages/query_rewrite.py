"""QueryRewriteStage — 검색 전 쿼리 재작성 (첫 턴: 고민 문구·용어 변환 / 후속 턴: condense)."""

from __future__ import annotations

import logging

from app.core.common.gemini import embed_dense_query
from app.modules.chat.history import select_history_window
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.state import PipelineState, check_precondition
from app.modules.search.query_rewriter import condense_query, rewrite_query

# condense 입력 이력은 직전 1~3턴이면 충분 — 생성용(1200)보다 타이트한 예산으로
# LLM 입력 토큰·지연 절감.
CONDENSE_HISTORY_TOKEN_BUDGET = 800

logger = logging.getLogger(__name__)


class QueryRewriteStage:
    async def execute(self, ctx: ChatContext) -> ChatContext:
        check_precondition(self.__class__.__name__, ctx)
        ctx.search_query = ctx.request.query
        rewrite_enabled = bool(ctx.runtime_config and ctx.runtime_config.retrieval.query_rewrite_enabled)

        if ctx.history:
            # 멀티턴 후속 턴 — 문맥 해소(standalone question) 재작성. 검색 전용이며
            # 생성 단계는 원본 질문+이력을 계속 사용한다. condense 게이트는
            # query_rewrite_enabled 토글과 독립 (DEFAULT_RUNTIME_CONFIG 가
            # rewrite_enabled=False 라 종속시키면 기본 봇에서 멀티턴 검색이 죽는다).
            # rewrite_enabled=True 면 종교 용어 변환까지 LLM 1회로 결합 수행.
            rewritten = await condense_query(
                ctx.request.query,
                select_history_window(ctx.history, token_budget=CONDENSE_HISTORY_TOKEN_BUDGET),
                term_rewrite=rewrite_enabled,
            )
        elif ctx.intent == "life":
            # 고민은 구어체 그대로 찾으면 위로가 되는 문단이 잘 안 나온다. 용어 변환 토글과는
            # 목적이 달라 토글이 꺼져 있어도 바꾼다. 실패하면 원래 문장으로 찾는다.
            rewritten = await rewrite_query(ctx.request.query, life=True)
        elif rewrite_enabled:
            rewritten = await rewrite_query(ctx.request.query, enabled=True)
        else:
            rewritten = ctx.request.query

        if rewritten != ctx.request.query:
            # 검색용 임베딩만 갱신 — original_query_embedding 은 불변 (캐시 일관성).
            try:
                embedding = await embed_dense_query(rewritten)
            except Exception as exc:
                if ctx.intent != "life" or ctx.query_embedding is None:
                    raise
                # 고민 문구는 있으면 좋은 것 — 임베딩이 실패하면 원래 문장으로 찾는다.
                logger.warning(
                    "query_rewrite: 고민 문구 임베딩 실패, 원래 문장으로 검색 | error=%s", type(exc).__name__
                )
                ctx.pipeline_state = PipelineState.QUERY_REWRITTEN
                return ctx
            ctx.search_query = rewritten
            ctx.rewritten_query = rewritten
            ctx.query_embedding = embedding
        ctx.pipeline_state = PipelineState.QUERY_REWRITTEN
        return ctx
