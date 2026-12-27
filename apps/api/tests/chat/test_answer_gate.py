"""근거가 약하면 답하지 않기 — 켜고 끄기, 문턱 경계, 막으면 안 되는 질문. 동기·스트림 양쪽."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from app.core.config import Settings, settings
from app.modules.chat.models import MessageRole, ResearchSession, SessionMessage
from app.modules.chat.pipeline.answer_gate import WEAK_EVIDENCE_ANSWER
from app.modules.chat.schemas import ChatRequest
from app.modules.chat.service import ChatService
from app.modules.chatbot.runtime_config import (
    ChatbotRuntimeConfig,
    GenerationConfig,
    RetrievalConfig,
    SearchModeConfig,
    TierConfig,
)
from app.modules.search.hybrid import SearchResult

NORMAL = "2026년 환율은 얼마인가요?"
PATHS = pytest.mark.parametrize("stream", [False, True], ids=["sync", "stream"])


def _config(*, rerank: bool = True, doctrine: bool = False, raw: bool = False) -> ChatbotRuntimeConfig:
    return ChatbotRuntimeConfig(
        chatbot_id="t",
        name="t",
        search=SearchModeConfig(
            mode="cascading", tiers=[TierConfig(sources=["A"], min_results=1, score_threshold=0.0)]
        ),
        generation=GenerationConfig(system_prompt="sp", raw_rag_only=raw),
        retrieval=RetrievalConfig(rerank_enabled=rerank, query_rewrite_enabled=False, doctrine_slot_enabled=doctrine),
    )


@pytest.fixture
def env(monkeypatch: pytest.MonkeyPatch) -> Iterator[SimpleNamespace]:
    monkeypatch.setattr(settings, "answer_gate_min_rerank_score", 0.5)
    saved: list[SessionMessage] = []

    async def create_message(message: SessionMessage) -> SessionMessage:
        message.id = uuid.uuid4()
        saved.append(message)
        return message

    repo = AsyncMock()
    repo.create_message.side_effect = create_message
    bots = AsyncMock()
    bots.get_config_id.return_value = None
    bots.build_runtime_config.return_value = _config()
    cache = AsyncMock()
    cache.check_cache.return_value = None
    service = ChatService(repo, bots, cache_service=cache)
    results = [SearchResult(text=f"말씀 {i}", volume="1", chunk_index=i, score=0.9, source="A") for i in range(2)]
    rerank_llm = AsyncMock()
    generated: list[str] = []
    contexts: list[list[str]] = []
    classify = AsyncMock(return_value="factoid")

    async def generate(query: str, context: list[SearchResult], **_kwargs: Any) -> str:
        generated.append(query)
        contexts.append([r.volume for r in context])
        return "생성한 답"

    async def generate_stream(query: str, context: list[SearchResult], **_kwargs: Any):
        generated.append(query)
        contexts.append([r.volume for r in context])
        yield "생성한 답"

    with (
        patch("app.modules.chat.pipeline.stages.intent_classifier.classify_intent", classify),
        patch("app.modules.chat.pipeline.stages.query_rewrite.rewrite_query", AsyncMock(side_effect=lambda q, **_: q)),
        patch("app.modules.chat.pipeline.stages.query_rewrite.embed_dense_query", AsyncMock(return_value=[0.1])),
        patch("app.modules.chat.pipeline.stages.embedding.embed_dense_query", AsyncMock(return_value=[0.1])),
        patch("app.modules.chat.pipeline.stages.search.cascading_search", AsyncMock(return_value=results)),
        patch("app.modules.search.reranker.generate_text", rerank_llm),
        patch("app.modules.chat.pipeline.stages.generation.generate_answer", generate),
        patch("app.modules.chat.service.generate_answer_stream", generate_stream),
        patch("app.modules.chat.service.pick_malssum_for_answer", AsyncMock(return_value=None)),
        patch.object(service.suggested_followups_stage, "execute", AsyncMock()),
        patch.object(service.closing_template_stage, "execute", AsyncMock()),
    ):
        yield SimpleNamespace(
            service=service,
            repo=repo,
            bots=bots,
            cache=cache,
            saved=saved,
            rerank_llm=rerank_llm,
            generated=generated,
            contexts=contexts,
            classify=classify,
        )


async def _ask(env: SimpleNamespace, stream: bool, query: str = NORMAL, **request: Any) -> tuple[str, list[Any]]:
    """(보인 답, 근거 카드)."""
    req = ChatRequest(query=query, chatbot_id="t", **request)
    if not stream:
        response = await env.service.process_chat(req)
        return response.answer, response.sources
    events: list[tuple[str, dict[str, Any]]] = []
    async for frame in env.service.process_chat_stream(req):
        head, data = frame.strip().split("\n", 1)
        events.append((head.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    assert [name for name, _ in events][-2:] == ["sources", "done"]
    env.unsourced = events[-2][1]["unsourced"]
    # 보류한 답은 웹이 "확인할 수 없음" 으로 끝내도록 unsourced 를 비운다(메타 안내의 "notice" 와 다르다).
    if not events[-2][1]["sources"] and not env.generated:
        assert events[-2][1]["unsourced"] is None
    return "".join(data["text"] for name, data in events if name == "chunk"), events[-2][1]["sources"]


def _scores(env: SimpleNamespace, top: float) -> None:
    env.rerank_llm.return_value = json.dumps({"scores": [0.0, top]})


@PATHS
async def test_off_by_default_generates_even_with_zero_score(
    env: SimpleNamespace, stream: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    default = Settings.model_fields["answer_gate_min_rerank_score"].default
    assert default is None
    monkeypatch.setattr(settings, "answer_gate_min_rerank_score", default)
    _scores(env, 0.0)
    answer, sources = await _ask(env, stream)
    assert env.generated == [NORMAL]
    assert "생성한 답" in answer and len(sources) == 2
    env.cache.store_cache.assert_awaited_once()


@PATHS
async def test_below_threshold_withholds_answer(
    env: SimpleNamespace, stream: bool, caplog: pytest.LogCaptureFixture
) -> None:
    _scores(env, 0.4)
    with caplog.at_level(logging.INFO, logger="app.modules.chat"):
        answer, sources = await _ask(env, stream)
    assert env.generated == []
    assert answer.startswith(WEAK_EVIDENCE_ANSWER) and sources == []
    env.cache.store_cache.assert_not_awaited()
    env.repo.create_citations.assert_not_awaited()
    env.repo.commit.assert_awaited_once()
    assert [m.role for m in env.saved] == [MessageRole.USER, MessageRole.ASSISTANT]
    assert env.saved[-1].content == answer
    assert env.saved[-1].resolved_answer_mode is None  # 모드 없는 답은 공개 질문 신청이 409 로 막힌다
    assert "max_rerank=0.40 threshold=0.50" in caplog.text
    assert "precondition failed" not in caplog.text


@PATHS
async def test_score_at_threshold_passes(env: SimpleNamespace, stream: bool) -> None:
    _scores(env, 0.5)
    answer, _ = await _ask(env, stream)
    assert env.generated == [NORMAL] and "생성한 답" in answer


@PATHS
@pytest.mark.parametrize(
    ("query", "mode"),
    [
        pytest.param("죽고 싶어요", None, id="direct"),
        pytest.param("너무 힘들고 우울해요", None, id="emotional"),
        pytest.param("너무 힘들고 우울해요", "theological", id="emotional-other-mode"),
        pytest.param(NORMAL, "pastoral", id="pastoral-mode"),
    ],
)
async def test_crisis_is_never_withheld(env: SimpleNamespace, stream: bool, query: str, mode: str | None) -> None:
    _scores(env, 0.0)
    answer, _ = await _ask(env, stream, query, answer_mode=mode)
    assert env.generated == [query] and "생성한 답" in answer


@PATHS
@pytest.mark.parametrize("case", ["disabled", "api_fail", "parse_fail"])
async def test_without_rerank_scores_passes(env: SimpleNamespace, stream: bool, case: str) -> None:
    if case == "disabled":
        env.bots.build_runtime_config.return_value = _config(rerank=False)
    elif case == "api_fail":
        env.rerank_llm.side_effect = RuntimeError("synthetic")
    else:
        env.rerank_llm.return_value = "점수 없음"
    answer, _ = await _ask(env, stream)
    assert env.generated == [NORMAL] and "생성한 답" in answer


@PATHS
async def test_followup_turn_passes(env: SimpleNamespace, stream: bool) -> None:
    session = ResearchSession(id=uuid.uuid4(), chatbot_config_id=None)
    env.repo.get_session.return_value = session
    env.repo.get_recent_messages.return_value = [
        SessionMessage(session_id=session.id, role=MessageRole.USER, content="참사랑이란?"),
        SessionMessage(session_id=session.id, role=MessageRole.ASSISTANT, content="위하는 사랑입니다."),
    ]
    _scores(env, 0.0)
    answer, _ = await _ask(env, stream, "그게 무슨 뜻이에요?", session_id=session.id)
    assert env.generated == ["그게 무슨 뜻이에요?"] and "생성한 답" in answer


@PATHS
@pytest.mark.parametrize("intent", ["conceptual", "reasoning"])
async def test_weak_doctrine_question_is_answered_from_the_principles(
    env: SimpleNamespace, stream: bool, intent: str
) -> None:
    """뜻을 묻는 질문은 막지 않는다. 약한 말씀은 버리고 근거 0건과 같은 길로 답한다."""
    env.classify.return_value = intent
    _scores(env, 0.4)
    answer, sources = await _ask(env, stream)
    assert "생성한 답" in answer and sources == []
    assert env.contexts == [[]]
    if stream:
        assert env.unsourced == "doctrine"
    env.cache.store_cache.assert_not_awaited()


@PATHS
async def test_weak_doctrine_question_keeps_the_commentary(env: SimpleNamespace, stream: bool) -> None:
    """해설 자리에서 찾은 문단은 남긴다. 근거가 있으니 카드로 보이고 '해설 기준' 표시는 붙지 않는다."""
    env.classify.return_value = "conceptual"
    env.bots.build_runtime_config.return_value = _config(doctrine=True)
    _scores(env, 0.4)
    commentary = [SearchResult(text="해설", volume="참부모론 해설.docx", chunk_index=0, score=0.9, source="Y")]
    with patch("app.modules.chat.pipeline.stages.search.hybrid_search", AsyncMock(return_value=commentary)):
        _, sources = await _ask(env, stream)
    assert env.contexts == [["참부모론 해설.docx"]]
    assert len(sources) == 1
    if stream:
        assert env.unsourced is None


@PATHS
async def test_weak_doctrine_question_is_withheld_for_raw_rag_bot(env: SimpleNamespace, stream: bool) -> None:
    """raw_rag_only 봇은 해설 기준 프롬프트를 쓰지 않으므로 그대로 보류한다."""
    env.classify.return_value = "conceptual"
    env.bots.build_runtime_config.return_value = _config(raw=True)
    _scores(env, 0.4)
    answer, _ = await _ask(env, stream)
    assert env.generated == [] and answer.startswith(WEAK_EVIDENCE_ANSWER)


@PATHS
@pytest.mark.parametrize("intent", ["life", "mixed"])
async def test_personal_struggle_is_never_withheld(env: SimpleNamespace, stream: bool, intent: str) -> None:
    """탓하는 글을 0점으로 매기므로 점수가 낮기 쉽다. 낱말로 잡지 못한 고민도 막지 않는다."""
    env.classify.return_value = intent
    _scores(env, 0.0)
    query = "남편과 자꾸 다투는데 어떻게 하면 좋을까요?"
    answer, _ = await _ask(env, stream, query)
    assert env.generated == [query] and "생성한 답" in answer
    assert env.contexts == [["1", "1"]]


@PATHS
async def test_fallback_answer_is_shown_but_not_cached(
    env: SimpleNamespace, stream: bool, monkeypatch: pytest.MonkeyPatch
) -> None:
    """유료 모델 대신 기본 모델이 쓴 답은 보여 주되, 유료 모델 답 자리에 저장하지 않는다."""
    _scores(env, 0.9)

    async def generate(*_args: Any, on_fallback: Any, **_kwargs: Any) -> str:
        on_fallback()
        return "대신 쓴 답"

    async def generate_stream(*_args: Any, on_fallback: Any, **_kwargs: Any):
        on_fallback()
        yield "대신 쓴 답"

    monkeypatch.setattr("app.modules.chat.pipeline.stages.generation.generate_answer", generate)
    monkeypatch.setattr("app.modules.chat.service.generate_answer_stream", generate_stream)
    answer, sources = await _ask(env, stream)
    assert "대신 쓴 답" in answer and len(sources) == 2
    env.cache.store_cache.assert_not_awaited()
    env.repo.commit.assert_awaited_once()
