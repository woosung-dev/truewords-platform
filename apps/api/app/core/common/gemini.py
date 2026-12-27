"""Gemini 클라이언트 중앙 관리. 모든 Gemini 호출은 이 모듈을 통해서만 수행.

§13.1 S1: 초기화는 app.core.common.gemini_client.get_client() 팩토리에 위임. 이 모듈은
고수준 API (임베딩/생성/스트리밍) 만 노출.

audit 2차 S-4 (2026-05-15): chat 생성/스트림에 application-level hard timeout 적용.
이전엔 retry_429=True 만으로 SDK 기본 동작에 의존 → 동시 요청 시 Gemini 무한 대기로
Cloud Run concurrency 잠김 + 비용 폭증 (메타 β single biggest production risk).
``asyncio.timeout`` (Python 3.11+) 으로 단발/스트림 별 cutoff 강제. TimeoutError 발생
시 caller (chat service / global exception handler) 가 사용자에 503 메시지 반환.
"""

import asyncio
from collections.abc import AsyncGenerator
from time import perf_counter

from google import genai
from google.genai import types

from app.core.common.gemini_client import get_client, get_helium_client

# 관리자 rag-trace 수집기. 꺼져 있으면 훅 비용은 ContextVar.get() 1회다.
from app.core.common.trace import current_trace
from app.core.config import settings

# 싱글턴 — retry_429=True (SDK 기본, 429 포함 재시도). chat 생성/쿼리 임베딩 전용.
_client = get_client()

MODEL_GENERATE = "gemini-3.5-flash-lite"
MODEL_HELIUM = "gemini-helium"
MODEL_EMBEDDING = "gemini-embedding-001"


def answer_model() -> str:
    """채팅 답을 쓰는 모델. 전용 유료 키가 있을 때만 Helium 이다."""
    return MODEL_HELIUM if settings.gemini_helium_api_key else MODEL_GENERATE


def _client_and_config(model: str, **config_kwargs) -> tuple[genai.Client, types.GenerateContentConfig]:
    """Helium 은 전용 유료 키로 부르고 생각을 짧게(low) 한다. 지정하지 않으면 답이 약 18초로 길어진다."""
    if model != MODEL_HELIUM:
        return _client, types.GenerateContentConfig(**config_kwargs)
    thinking = types.ThinkingConfig(thinking_level=types.ThinkingLevel.LOW)
    return get_helium_client(), types.GenerateContentConfig(thinking_config=thinking, **config_kwargs)


async def embed_dense_query(text: str) -> list[float]:
    """쿼리용 dense 임베딩 (비동기). output_dimensionality=1536 고정."""
    t = current_trace.get()
    started = perf_counter() if t is not None else 0.0
    try:
        async with asyncio.timeout(settings.gemini_generate_timeout_seconds):
            result = await _client.aio.models.embed_content(
                model=MODEL_EMBEDDING,
                contents=text,
                config=types.EmbedContentConfig(
                    task_type="RETRIEVAL_QUERY",
                    output_dimensionality=1536,
                ),
            )
    except BaseException as exc:
        if t is not None:
            t.record_llm("gemini.embed_dense_query", MODEL_EMBEDDING, started, error=exc)
        raise
    if t is not None:
        t.record_llm("gemini.embed_dense_query", MODEL_EMBEDDING, started)
    return result.embeddings[0].values


async def generate_text(
    prompt: str,
    system_instruction: str = "",
    model: str = MODEL_GENERATE,
    response_schema: dict | None = None,
    timeout_seconds: float | None = None,
) -> str:
    """텍스트 생성 (비동기).

    audit 2차 S-4: ``settings.gemini_generate_timeout_seconds`` hard cutoff.
    ``timeout_seconds`` 를 주면 그 값이 상한이다(긴 생성 전용, 생략하면 기존 동작).
    ``response_schema`` 를 주면 JSON 모드로 호출해 모델이 그 스키마의 JSON 만 내게 한다.
    """
    config_kwargs: dict = {}
    if system_instruction:
        config_kwargs["system_instruction"] = system_instruction
    if response_schema is not None:
        config_kwargs["response_mime_type"] = "application/json"
        config_kwargs["response_schema"] = response_schema
    client, config = _client_and_config(model, **config_kwargs)
    t = current_trace.get()
    started = perf_counter() if t is not None else 0.0
    try:
        async with asyncio.timeout(timeout_seconds or settings.gemini_generate_timeout_seconds):
            response = await client.aio.models.generate_content(
                model=model,
                contents=prompt,
                config=config,
            )
    except BaseException as exc:
        if t is not None:
            t.record_llm("gemini.generate_text", model, started, error=exc)
        raise
    if t is not None:
        t.record_llm("gemini.generate_text", model, started, getattr(response, "usage_metadata", None))
    return response.text


async def generate_text_stream(
    prompt: str,
    system_instruction: str = "",
    model: str = MODEL_GENERATE,
) -> AsyncGenerator[str, None]:
    """텍스트 스트리밍 생성 (비동기 제너레이터).

    audit 2차 S-4: ``settings.gemini_stream_timeout_seconds`` 가 stream 누적 시간
    상한. chunk 단위가 아닌 전체 stream lifetime cutoff — 마지막 chunk 가 시간 안
    yield 되지 않으면 TimeoutError. caller 는 partial result 도 손실 가능성 가정.
    """
    config_kwargs = {"system_instruction": system_instruction} if system_instruction else {}
    client, config = _client_and_config(model, **config_kwargs)
    # google-genai >=0.8.0 에서 generate_content_stream 이 coroutine 으로 변경됨.
    # 직접 async for 시 'object with __aiter__ method, got coroutine' TypeError.
    # await 로 AsyncIterator 를 먼저 받은 뒤 async for 로 chunk 소비.
    t = current_trace.get()
    started = perf_counter() if t is not None else 0.0
    usage = None
    error: BaseException | None = None
    try:
        async with asyncio.timeout(settings.gemini_stream_timeout_seconds):
            stream = await client.aio.models.generate_content_stream(
                model=model,
                contents=prompt,
                config=config,
            )
            async for chunk in stream:
                if t is not None:
                    # usage_metadata 는 마지막 chunk 에 누적값으로 온다.
                    usage = getattr(chunk, "usage_metadata", None) or usage
                if chunk.text:
                    yield chunk.text
    except BaseException as exc:
        error = exc
        raise
    finally:
        if t is not None:
            t.record_llm("gemini.generate_text_stream", model, started, usage, error=error)
