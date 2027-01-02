"""스트리밍 답변 생성기. Gemini 스트리밍 API를 래핑."""

import asyncio
from collections.abc import AsyncGenerator, Callable
from contextlib import aclosing

from app.core.common.gemini import MODEL_GENERATE, answer_model, generate_text_stream
from app.modules.chat.generator import HELIUM_WAIT_SECONDS, log_answer_fallback
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import ensure_counsel_in_answer
from app.modules.chat.pipeline.state import PipelineState
from app.modules.chat.prompt import build_context_prompt
from app.modules.chatbot.runtime_config import GenerationConfig
from app.modules.safety.output_filter import StreamingSanitizer
from app.modules.search.hybrid import SearchResult


async def generate_answer_stream(
    query: str,
    results: list[SearchResult],
    *,
    generation_config: GenerationConfig,
    history: list[tuple[str, str]] | None = None,
    on_fallback: Callable[[], None] | None = None,
) -> AsyncGenerator[str]:
    """검색 결과 기반 스트리밍 답변 생성. R2 — GenerationConfig 단일 인자.

    유료 모델이 첫 글자를 내기 전에 실패하면 기본 모델로 답하고 ``on_fallback`` 을 부른다.
    글자가 나간 뒤의 실패는 두 답이 이어 붙지 않게 그대로 올린다.
    """
    prompt = build_context_prompt(query, results, history=history)
    model = answer_model()
    if model != MODEL_GENERATE:
        paid = generate_text_stream(prompt, system_instruction=generation_config.system_prompt, model=model)
        async with aclosing(paid):
            try:
                async with asyncio.timeout(HELIUM_WAIT_SECONDS):
                    first = await anext(paid, None)
            except Exception as exc:
                log_answer_fallback(exc)
                if on_fallback:
                    on_fallback()
            else:
                if first is not None:
                    yield first
                async for chunk in paid:
                    yield chunk
                return
    default = generate_text_stream(prompt, system_instruction=generation_config.system_prompt, model=MODEL_GENERATE)
    async with aclosing(default):
        async for chunk in default:
            yield chunk


async def sanitize_answer_stream(chunks: AsyncGenerator[str], ctx: ChatContext) -> AsyncGenerator[str]:
    """안전 조각을 내보내고 끝까지 읽었을 때만 위기 안내를 붙여 최종 답을 채운다. 중단 시 원본 생성기도 닫는다."""
    sanitizer = StreamingSanitizer(context_texts=[r.text for r in ctx.context_results])
    answer: list[str] = []
    guidance: str | None = None
    async with aclosing(chunks):
        async for chunk in chunks:
            released = sanitizer.feed(chunk)
            if sanitizer.aborted:
                guidance = released
                if released:
                    yield released
                break
            answer.append(chunk)
            if released:
                yield released
        if not sanitizer.aborted:
            tail = sanitizer.flush()
            if tail:
                yield tail
    ctx.stream_sanitizer_aborted = sanitizer.aborted
    streamed = guidance if guidance is not None else "".join(answer)
    # 동기 GenerationStage 와 같게 위기 답변엔 상담 권유를 항상 붙인다 (모델 누락·빈 답·필터 중단 방어).
    ctx.answer = (
        ensure_counsel_in_answer(streamed, ctx.request.query) if ctx.resolved_answer_mode == "pastoral" else streamed
    )
    if counsel_tail := ctx.answer[len(streamed) :]:
        yield counsel_tail
    ctx.pipeline_state = PipelineState.GENERATED
