"""채팅 답만 전용 유료 키와 Helium 으로 쓴다."""

from types import SimpleNamespace
from unittest.mock import AsyncMock, MagicMock

import pytest
from google.genai import types
from pydantic import SecretStr

from app.core.common import gemini, gemini_client
from app.modules.chat.generator import generate_answer
from app.modules.chat.pipeline.stages.generation import prompt_version
from app.modules.chat.stream_generator import generate_answer_stream
from app.modules.chatbot.runtime_config import ChatbotRuntimeConfig, GenerationConfig, RetrievalConfig, SearchModeConfig


def _fake_client() -> MagicMock:
    async def chunks():
        yield SimpleNamespace(text="답")

    client = MagicMock()
    client.aio.models.generate_content = AsyncMock(return_value=SimpleNamespace(text="답"))
    client.aio.models.generate_content_stream = AsyncMock(side_effect=lambda **_: chunks())
    return client


@pytest.fixture
def clients(monkeypatch):
    base, helium = _fake_client(), _fake_client()
    monkeypatch.setattr(gemini, "_client", base)
    monkeypatch.setattr(gemini, "get_helium_client", lambda: helium)
    return base.aio.models, helium.aio.models


async def _write_answers() -> None:
    config = GenerationConfig(system_prompt="지침")
    assert await generate_answer("질문", [], generation_config=config) == "답"
    assert [c async for c in generate_answer_stream("질문", [], generation_config=config)] == ["답"]


async def test_answers_use_helium_key_with_low_thinking(monkeypatch, clients) -> None:
    base, helium = clients
    monkeypatch.setattr(gemini.settings, "gemini_helium_api_key", SecretStr("paid"))
    await _write_answers()

    for call in (helium.generate_content.await_args, helium.generate_content_stream.await_args):
        assert call.kwargs["model"] == "gemini-helium"
        assert call.kwargs["config"].system_instruction == "지침"
        assert call.kwargs["config"].thinking_config.thinking_level == types.ThinkingLevel.LOW
    base.generate_content.assert_not_awaited()
    base.generate_content_stream.assert_not_awaited()

    # 답이 아닌 호출(분류·재정렬 등)은 전용 키가 있어도 원래 키와 모델 그대로다.
    await gemini.generate_text("분류")
    assert base.generate_content.await_args.kwargs["model"] == gemini.MODEL_GENERATE
    assert base.generate_content.await_args.kwargs["config"].thinking_config is None


@pytest.mark.parametrize("key", [None, SecretStr("")])
async def test_answers_stay_on_default_model_without_helium_key(monkeypatch, clients, key) -> None:
    base, helium = clients
    monkeypatch.setattr(gemini.settings, "gemini_helium_api_key", key)
    await _write_answers()

    for call in (base.generate_content.await_args, base.generate_content_stream.await_args):
        assert call.kwargs["model"] == gemini.MODEL_GENERATE
        assert call.kwargs["config"].thinking_config is None
    helium.generate_content.assert_not_awaited()


def test_helium_client_uses_its_own_key(monkeypatch) -> None:
    made = MagicMock()
    monkeypatch.setattr(gemini_client.genai, "Client", made)
    monkeypatch.setattr(gemini_client.settings, "gemini_helium_api_key", SecretStr("paid"))
    gemini_client.get_helium_client.cache_clear()
    try:
        gemini_client.get_helium_client()
    finally:
        gemini_client.get_helium_client.cache_clear()
    assert made.call_args.kwargs["api_key"] == "paid"


def test_saved_answers_are_split_only_while_helium_writes(monkeypatch) -> None:
    config = ChatbotRuntimeConfig(
        chatbot_id="t",
        name="t",
        search=SearchModeConfig(mode="weighted"),
        generation=GenerationConfig(system_prompt="지침"),
        retrieval=RetrievalConfig(),
    )
    before = prompt_version(config)
    monkeypatch.setattr(gemini.settings, "gemini_helium_api_key", SecretStr("paid"))
    assert prompt_version(config) != before
    monkeypatch.setattr(gemini.settings, "gemini_helium_api_key", None)
    assert prompt_version(config) == before
