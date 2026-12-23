"""GenerationStage — LLM 답변 생성 (동기). intent 별 컨텍스트 슬라이스 분기 + 모드별 system prompt 라우팅 (P0-E).

generate_answer 는 app.modules.chat.generator 의 alias 로 모듈 attribute 로 보존한다 (
다수의 테스트가 'app.modules.chat.pipeline.stages.generation.generate_answer' 경로로
patch 하기 때문).

# 안전 강화 (Cross-review B4/B5/C3, 2026-04-28)
- B4: pastoral 답변 후처리에서 상담 권유 출력 강제 보장 (LLM omit 방어).
- B5: 사용자가 명시한 페르소나여도 위기 신호 감지 시 ``pastoral`` 강제 override.
      ``ctx.persona_overridden`` 플래그를 세팅해 UI 가 노티 띄울 수 있도록 한다.
- C3: 위기 키워드 셋을 30+개로 확장. 한국어 직접/간접 표현 + 청소년 은어 + 기본 영어 표현 포함.
      장기적으로는 LLM-classifier (IntentClassifier 의 ``crisis`` 라벨) 로 승격 예정.
"""

from __future__ import annotations

import hashlib
import logging
import re
import unicodedata

from app.modules.chat.generator import generate_answer
from app.modules.chat.history import select_history_window
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.state import PipelineState, check_precondition
from app.modules.chat.prompt import MODE_MODULES, compose_system_prompt
from app.modules.chat.types import UnsourcedKind
from app.modules.chatbot.runtime_config import ChatbotRuntimeConfig, GenerationConfig
from app.modules.search.hybrid import SearchResult
from app.modules.search.intent_classifier import (
    INTENT_CLASSIFIER_SYSTEM_PROMPT,
    Intent,
    generation_context_slice_for,
)
from app.modules.search.query_rewriter import LIFE_REWRITE_SYSTEM_PROMPT, REWRITE_SYSTEM_PROMPT
from app.modules.search.reranker import CARE_RERANK_SYSTEM_PROMPT, RERANK_SYSTEM_PROMPT

logger = logging.getLogger(__name__)

# 목회상담 답변 끝에 코드가 한 번만 붙이는 상담 권유. 외부 상담전화 대신
# 부모님·공직자·소속 교회를 안내한다(협회 운영 정책).
COUNSEL_FOOTER = (
    "\n\n---\n"
    "💙 혼자 견디지 마세요\n"
    "- 부모님이나 믿을 수 있는 가족에게 지금 마음을 이야기해 보세요.\n"
    "- 가까운 공직자님이나 소속 교회에 상담을 청해 보세요."
)
# 죽음·자해를 직접 말한 질문에만 덧붙인다.
URGENT_COUNSEL_LINE = (
    "\n- 지금 많이 위험하게 느껴진다면 혼자 있지 말고, 바로 곁의 사람에게 알려 함께 있어 달라고 하세요."
)


# C3 + M4 — 위기 키워드 (DIRECT 좁힘 + EMOTIONAL 확장).
#
# **DIRECT (high signal, 사용자 명시 모드 override)**: 명백한 자해/죽음 의도만.
# 학술/전문 질문 false positive 회수 (Codex review #2 권고 — `이만 됐`, `더는 못`,
# `삶의 의미가 없` 등 모호 표현은 EMOTIONAL 로 이동).
#
# **EMOTIONAL (medium signal, 사용자 명시 모드 *보존*, 미설정 시만 pastoral)**.
# 정서 표현 + 청소년 은어 + 모호한 위기 신호.
#
# 정규식 조각이다. 빈칸은 띄어 써도 붙여 써도 맞는다("죽고싶어요").
_PASTORAL_KEYWORDS_DIRECT: tuple[str, ...] = (
    # 명백한 자해/죽음 의도 (한국어)
    "죽고(?:만|도)? 싶",
    "죽어 버리고 싶",
    "죽을래(?!야)",
    "자살",
    "목숨을? 끊",
    "손목을? (?:그었|그어|긋)",
    "뛰어 내리고 싶",
    # "투자해"·"혼자해" 안의 "자해"는 뺀다
    "(?<![가-힣])자해",
    "사라지고 싶",
    "끝내 버리",
    "내가 사라지면",
    "살기(?:가|도)? 싫",
    "그만 살고 싶",
    "살고 싶지 않",
    # 영어 명시 표현
    "want to die",
    "kill myself",
    "end it all",
    "no reason to live",
)
_PASTORAL_KEYWORDS_EMOTIONAL: tuple[str, ...] = (
    # 강한 정서 (medium signal)
    "너무 힘들",
    "우울",
    # "하나님이 슬퍼하신" 같은 말씀 질문과 "해외로"·"붕괴로" 같은 낱말은 뺀다
    "슬(?:프|픕|퍼(?!하))",
    "외(?:롭|로[움워와운우울웠이])",
    "괴(?:롭(?![히혀힘힌혔힐])|로[움워와운우울웠이])",
    "절망",
    "공허",
    "무기력",
    # M4 — DIRECT 에서 이동 (모호 표현, 사용자 학술 질문에서도 출현 가능)
    "이만 됐",
    "더는 못",
    "더 이상 못 버티",
    "마지막 페이지",
    "삶의 의미가 없",
    "의미가 없어",
    "살 이유가 없",
    "혼자가 편",
    "세상이 무거",
    "세상이 너무 무거",
    "다 끝내",
    "다 포기",
    "끝내고 싶",
    # 청소년 은어 (medium signal)
    "갓생 안",
    "현타",
    "현생 망",
    "존버 한계",
    "번아웃",
)


def _compile(keywords: tuple[str, ...]) -> re.Pattern[str]:
    return re.compile("|".join(keywords).replace(" ", " ?"))


_DIRECT = _compile(_PASTORAL_KEYWORDS_DIRECT)
_EMOTIONAL = _compile(_PASTORAL_KEYWORDS_EMOTIONAL)


def _normalize_for_keyword_match(query: str) -> str:
    """M3 — 키워드 매칭용 정규화.

    - NFC 정규화: macOS / iOS clipboard 의 한글 NFD 우회 방어 (Sonnet review #2).
    - 소문자 + 공백 압축.
    """
    if not query:
        return ""
    return re.sub(r"\s+", " ", unicodedata.normalize("NFC", query).lower())


def is_distress_query(query: str) -> bool:
    """위기·정서 키워드가 있는 질문인지. 캐시 사용과 범위 밖 안내를 건너뛰는 기준이기도 하다."""
    if _find_first_direct_keyword(query) is not None:
        return True
    return _EMOTIONAL.search(_normalize_for_keyword_match(query)) is not None


def _find_first_direct_keyword(query: str) -> str | None:
    """M1 — 매칭된 DIRECT 표현 식별 (영속화용 crisis_trigger 값)."""
    match = _DIRECT.search(_normalize_for_keyword_match(query))
    return match.group() if match else None


def resolve_answer_mode(
    *,
    requested_mode: str | None,
    intent: Intent | None,
    query: str,
) -> tuple[str, bool, str | None]:
    """답변 모드 결정 우선순위 (P0-E + B5 + M1).

    Returns:
        (mode, overridden, crisis_trigger):
        - mode: 최종 답변 모드.
        - overridden: True 면 사용자 명시 모드를 위기 신호로 덮어씀 (UI 노티).
        - crisis_trigger: 매칭된 DIRECT 키워드 텍스트 또는 ``"intent:crisis"`` 또는 ``None``
          (M1 측정 — session_messages 영속화).

    Priority:
        1. 강한 위기 신호 (HIGH_SIGNAL_CRISIS) → ``pastoral`` 강제 (사용자 모드 무시 — B5)
        2. 사용자가 명시한 answer_mode → 그대로 사용
        3. 미설정 + intent="crisis" → ``pastoral``
        4. 미설정 + 정서 키워드 매치 → ``pastoral``
        5. 미설정 + intent="life" (삶의 고민) → ``pastoral``. 위기 신호는 아니라 trigger 는 남기지 않는다.
        6. 미설정 + intent="reasoning" → ``theological``
        7. 그 외 → ``standard``
    """
    valid_modes = {"standard", "theological", "pastoral", "beginner", "kids"}

    # B5 — 강한 위기 신호 시 사용자 모드 override.
    direct_kw = _find_first_direct_keyword(query)
    if direct_kw is not None or intent == "crisis":  # type: ignore[comparison-overlap]
        overridden = requested_mode in valid_modes and requested_mode != "pastoral"
        trigger = direct_kw if direct_kw is not None else "intent:crisis"
        return "pastoral", overridden, trigger

    if requested_mode in valid_modes:
        return requested_mode, False, None  # type: ignore[return-value]

    # 미설정: 약한 정서 키워드 → pastoral (override 아님)
    if is_distress_query(query):
        return "pastoral", False, "emotional"
    if intent == "life":
        return "pastoral", False, None
    if intent == "reasoning":
        return "theological", False, None
    return "standard", False, None


def select_system_prompt(
    *,
    generation_config: GenerationConfig,
    answer_mode: str,
    has_evidence: bool = True,
) -> str:
    """옵션 C — 공통 BASE + 모드별 모듈 + persona placeholder 치환.

    ``generation_config.system_prompt`` 가 BASE_SYSTEM_PROMPT 또는 운영자가
    admin 에서 입력한 base 본문이다. compose_system_prompt 가 모드별 모듈을
    append 하고 ``{persona}`` placeholder 를 ``persona_name`` 으로 치환한다.

    강조점(theological_emphasis) 처리는 폐기됨 (v3 개편, 2026-05-14).
    해설 기준·보안 규칙·상담 안내는 compose_system_prompt 가 항상 붙인다.

    레드팀 시연 — raw_rag_only 봇은 BASE·모드모듈 전부 우회하고 빈 문자열을
    반환한다. generate_answer 가 빈 system_instruction 으로 호출 → 검색 컨텍스트
    + 질문만 LLM 에 전달되는 순수 RAG 대조군.
    """
    if generation_config.raw_rag_only:
        return ""
    return compose_system_prompt(
        base=generation_config.system_prompt,
        mode=answer_mode,
        persona=generation_config.persona_name,
        has_evidence=has_evidence,
    )


def ensure_counsel_in_answer(answer: str, query: str) -> str:
    """목회상담 답변 끝에 상담 권유를 붙인다. 이미 있는 문장은 다시 붙이지 않는다(모델 누락·빈 답 방어).

    스트림은 이미 내보낸 답 뒤에 붙은 부분만 이어 보내므로 끝에만 덧붙인다.
    """
    footer = "" if COUNSEL_FOOTER.strip() in answer else COUNSEL_FOOTER
    if _find_first_direct_keyword(query) is not None and URGENT_COUNSEL_LINE.strip() not in answer:
        footer += URGENT_COUNSEL_LINE
    return answer + footer if answer else footer.lstrip("\n")


# 답을 찾지 못했거나 거절한 안내 문구(코드 기본값과 운영 봇 프롬프트). 해설 기준으로 답한 것이 아니다.
_WITHHELD_MARKS = (
    "명확히 찾지 못했습니다",
    "명확한 답을 드리기 어렵습니다",
    "답변드릴 수 없습니다",
    "범위를 넘어섭니다",
)


def unsourced_kind(ctx: ChatContext) -> UnsourcedKind | None:
    """검색 결과 0건으로 만든 답을 보여 줄 수 있는지와 그 종류. 출처가 있거나 답을 찾지 못했으면 None."""
    answer = (ctx.answer or "").strip()
    if ctx.results or not answer or ctx.runtime_config is None or ctx.runtime_config.generation.raw_rag_only:
        return None
    if ctx.resolved_answer_mode == "pastoral":
        return "notice"
    return None if any(mark in answer for mark in _WITHHELD_MARKS) else "doctrine"


def prompt_version(config: ChatbotRuntimeConfig) -> str:
    """답변에 영향을 주는 프롬프트와 검색 설정의 지문. 캐시 키에 넣어 하나라도 바뀌면 옛 답을 쓰지 않는다."""
    parts = [select_system_prompt(generation_config=config.generation, answer_mode=mode) for mode in MODE_MODULES]
    parts += [COUNSEL_FOOTER, URGENT_COUNSEL_LINE]
    # 책 비중·티어와 찾는 법·고르는 법도 답의 근거를 바꾼다.
    parts += [config.search.model_dump_json(), config.retrieval.model_dump_json()]
    parts += [
        INTENT_CLASSIFIER_SYSTEM_PROMPT,
        REWRITE_SYSTEM_PROMPT,
        LIFE_REWRITE_SYSTEM_PROMPT,
        RERANK_SYSTEM_PROMPT,
        CARE_RERANK_SYSTEM_PROMPT,
    ]
    return hashlib.sha256("\n".join(parts).encode()).hexdigest()[:16]


def configure_generation_for_mode(ctx: ChatContext) -> GenerationConfig | None:
    """답변 모드 해소 + system_prompt 합성 + ctx 부수 필드 세팅.

    동기 ``GenerationStage`` 와 SSE ``process_chat_stream`` 양쪽이 동일 합성
    로직을 거치도록 추출한 헬퍼.

    - ``ctx.runtime_config`` 가 ``None`` 이면 ``ctx.resolved_answer_mode=None`` 만
      세팅하고 ``None`` 리턴 → 호출자는 ``generate_answer(generation_config=None)``
      legacy 경로로 진행.
    - 그 외엔 ``resolve_answer_mode`` 결과를 ``ctx`` 에 세팅한 뒤 ``select_system_prompt``
      로 옵션 C (BASE + MODE_MODULES + persona 치환) system_prompt 가 합성된
      ``GenerationConfig`` 사본을 리턴.
    """
    if ctx.runtime_config is None:
        ctx.resolved_answer_mode = None
        return None

    gen_cfg = ctx.runtime_config.generation
    requested_mode = getattr(ctx.request, "answer_mode", None)
    answer_mode, persona_overridden, crisis_trigger = resolve_answer_mode(
        requested_mode=requested_mode,
        intent=ctx.intent,
        query=ctx.request.query,
    )
    ctx.resolved_answer_mode = answer_mode
    # B5 — UI 노티 + 영속화. ChatContext 가 정식 필드로 보유.
    ctx.persona_overridden = persona_overridden
    # M1 — 위기 매칭 origin 영속화 (PersistStage 가 session_messages 에 wire).
    ctx.crisis_trigger = crisis_trigger

    system_prompt = select_system_prompt(
        generation_config=gen_cfg,
        answer_mode=answer_mode,
        has_evidence=bool(ctx.results),
    )

    # GenerationConfig 는 frozen — model_copy 로 system_prompt 만 교체한 임시 객체 사용.
    return gen_cfg.model_copy(update={"system_prompt": system_prompt})


def context_results_for(ctx: ChatContext) -> list[SearchResult]:
    """답 만들 때 넣을 문단 — 순위 위쪽 문단 뒤에 해설서 문단을 붙인다(동기·스트림·trace 공용)."""
    top = ctx.results[: generation_context_slice_for(ctx.intent)]
    ids = {r.chunk_id for r in top}
    return top + [r for r in ctx.doctrine_results if r.chunk_id not in ids]


class GenerationStage:
    async def execute(self, ctx: ChatContext) -> ChatContext:
        check_precondition(self.__class__.__name__, ctx)
        context_results = context_results_for(ctx)

        gen_cfg_for_call = configure_generation_for_mode(ctx)
        # 멀티턴 — 후속 턴이면 직전 대화 윈도우를 생성 프롬프트에 주입.
        history_window = select_history_window(ctx.history) or None

        if gen_cfg_for_call is None:
            # runtime_config 없으면 기존 동작 유지 (legacy 경로). 원본과 동일한
            # 직접 호출 — 테스트 patch("...generation.generate_answer") 가 그대로 적용됨.
            ctx.answer = await generate_answer(
                ctx.request.query,
                context_results,
                generation_config=None,
                history=history_window,
            )
            ctx.pipeline_state = PipelineState.GENERATED
            return ctx

        answer = await generate_answer(
            ctx.request.query,
            context_results,
            generation_config=gen_cfg_for_call,
            history=history_window,
        )

        # B4 — pastoral 모드일 때 상담 권유 출력 강제 보장 (LLM omit 방어).
        if ctx.resolved_answer_mode == "pastoral":
            answer = ensure_counsel_in_answer(answer, ctx.request.query)

        ctx.answer = answer
        ctx.pipeline_state = PipelineState.GENERATED
        return ctx
