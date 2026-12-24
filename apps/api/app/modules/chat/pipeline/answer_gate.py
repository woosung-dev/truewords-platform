"""근거가 약하면 답하지 않기 — 재순위 최고점이 문턱 미만이면 생성을 건너뛴다. 기본 꺼짐."""

from __future__ import annotations

import logging

from app.core.common.log_helpers import query_fingerprint
from app.core.config import settings
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import resolve_answer_mode
from app.modules.chat.pipeline.state import PipelineState

logger = logging.getLogger(__name__)

WEAK_EVIDENCE_ANSWER = (
    "제공된 말씀에서 이 질문에 답할 만한 근거를 찾지 못했습니다. "
    "질문을 조금 더 구체적으로 바꾸어 다시 물어봐 주시면 도와드리겠습니다."
)


def withhold_weak_evidence(ctx: ChatContext) -> bool:
    """RerankStage 직후에 부른다. True 면 ctx 에 안내문을 채웠으니 호출자는 생성 없이 마무리한다."""
    threshold = settings.answer_gate_min_rerank_score
    scores = [r.rerank_score for r in ctx.results if r.rerank_score is not None]
    # 재순위는 원 질문 한 문장만 본다. 이어 묻기("그게 무슨 뜻이에요?")는 점수가 낮게 나올 수 있어 막지 않는다.
    if threshold is None or not scores or ctx.history:
        return False
    # 위기·정서 질문은 상담 안내까지 이어져야 한다. 고른 모드와 무관하게 정서 키워드까지 넓게 잡으려고 모드를 비워 판정한다.
    mode, _, _ = resolve_answer_mode(requested_mode=None, intent=ctx.intent, query=ctx.request.query)
    if "pastoral" in (mode, ctx.request.answer_mode):
        return False
    if (top := max(scores)) >= threshold:
        return False
    logger.info(
        "answer_gate: 근거 부족으로 답변 보류 | query=%s max_rerank=%.2f threshold=%.2f",
        query_fingerprint(ctx.request.query),
        top,
        threshold,
    )
    ctx.answer = WEAK_EVIDENCE_ANSWER
    ctx.results = []
    ctx.pipeline_state = PipelineState.EVIDENCE_TERMINATED
    return True
