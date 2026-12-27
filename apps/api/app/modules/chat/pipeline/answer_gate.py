"""근거가 약하면 답하지 않기 — 재순위 최고점이 문턱 미만이면 생성을 건너뛴다. 기본 꺼짐.

고민이 섞인 질문은 막지 않고, 뜻(교리)을 묻는 질문은 약한 말씀만 버리고 해설 기준으로 답한다.
"""

from __future__ import annotations

import logging

from app.core.common.log_helpers import query_fingerprint
from app.core.config import settings
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import is_distress_query
from app.modules.chat.pipeline.state import PipelineState
from app.modules.search.intent_classifier import CARE_INTENTS, Intent

logger = logging.getLogger(__name__)

WEAK_EVIDENCE_ANSWER = (
    "제공된 말씀에서 이 질문에 답할 만한 근거를 찾지 못했습니다. "
    "질문을 조금 더 구체적으로 바꾸어 다시 물어봐 주시면 도와드리겠습니다."
)

# 해설 기준으로 답하는 뜻 질문. 사실 질문(factoid)은 지어낼 위험이 커서 보류한다.
DOCTRINE_INTENTS: frozenset[Intent] = frozenset({"conceptual", "reasoning"})


def withhold_weak_evidence(ctx: ChatContext) -> bool:
    """RerankStage 직후에 부른다. True 면 ctx 에 안내문을 채웠으니 호출자는 생성 없이 마무리한다.

    뜻 질문은 약한 말씀을 버린 뒤 False 를 돌려준다 — 근거 0건일 때와 같은 길로 답한다.
    """
    threshold = settings.answer_gate_min_rerank_score
    scores = [r.rerank_score for r in ctx.results if r.rerank_score is not None]
    # 재순위는 원 질문 한 문장만 본다. 이어 묻기("그게 무슨 뜻이에요?")는 점수가 낮게 나올 수 있어 막지 않는다.
    if threshold is None or not scores or ctx.history:
        return False
    # 힘든 마음을 털어놓은 질문은 상담 권유까지 이어져야 한다. 고른 모드와 무관하게 막지 않는다.
    if is_distress_query(ctx.request.query) or ctx.request.answer_mode == "pastoral" or ctx.intent in CARE_INTENTS:
        return False
    if (top := max(scores)) >= threshold:
        return False
    logger.info(
        "answer_gate: 근거 부족 | query=%s intent=%s max_rerank=%.2f threshold=%.2f",
        query_fingerprint(ctx.request.query),
        ctx.intent,
        top,
        threshold,
    )
    ctx.results = []
    raw_rag_only = ctx.runtime_config is not None and ctx.runtime_config.generation.raw_rag_only
    if ctx.intent in DOCTRINE_INTENTS and not raw_rag_only:
        return False
    ctx.answer = WEAK_EVIDENCE_ANSWER
    ctx.pipeline_state = PipelineState.EVIDENCE_TERMINATED
    return True
