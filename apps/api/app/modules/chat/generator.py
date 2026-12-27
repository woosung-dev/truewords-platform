import logging
from collections.abc import Callable

from app.core.common.gemini import MODEL_GENERATE, answer_model, generate_text
from app.modules.chat.prompt import build_context_prompt
from app.modules.chatbot.runtime_config import GenerationConfig
from app.modules.search.hybrid import SearchResult

logger = logging.getLogger(__name__)

# 유료 모델(Helium)을 기다리는 시간. 실측 답 하나가 가장 길 때 8.7초였다. 넘기면 기본 모델이 답한다.
HELIUM_WAIT_SECONDS = 15.0


def log_answer_fallback(exc: Exception) -> None:
    """오류 본문에는 질문이나 키 정보가 섞일 수 있어 종류와 코드만 남긴다."""
    logger.warning("Helium 답 실패, 기본 모델로 답한다: %s %s", type(exc).__name__, getattr(exc, "code", None))


async def generate_answer(
    query: str,
    results: list[SearchResult],
    *,
    generation_config: GenerationConfig,
    history: list[tuple[str, str]] | None = None,
    on_fallback: Callable[[], None] | None = None,
) -> str:
    """검색 결과 기반 답변 생성. system_prompt 는 GenerationConfig 에서 직접 사용.

    유료 모델이 실패하면 기본 모델로 한 번 더 답하고 ``on_fallback`` 을 부른다.

    R2 본 리팩토링 — ChatbotRuntimeConfig.generation 단일 객체로 통일.
    """
    prompt = build_context_prompt(query, results, history=history)
    model = answer_model()
    if model != MODEL_GENERATE:
        try:
            return await generate_text(
                prompt,
                system_instruction=generation_config.system_prompt,
                model=model,
                timeout_seconds=HELIUM_WAIT_SECONDS,
            )
        except Exception as exc:
            log_answer_fallback(exc)
            if on_fallback:
                on_fallback()
    return await generate_text(
        prompt,
        system_instruction=generation_config.system_prompt,
        model=MODEL_GENERATE,
    )
