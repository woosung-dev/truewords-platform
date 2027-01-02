"""답변 마무리(위기 안내·Safety·후처리·저장)의 겉 동작 고정 — 동기·스트림, 정상·중단·빈 답."""

from __future__ import annotations

import json
import logging
import uuid
from collections.abc import Iterator
from types import SimpleNamespace
from typing import Any
from unittest.mock import AsyncMock, patch

import pytest

from app.modules.cache.schemas import CacheHit
from app.modules.chat.models import ResearchSession, SessionMessage
from app.modules.chat.pipeline.stages.generation import COUNSEL_FOOTER, URGENT_COUNSEL_LINE
from app.modules.chat.schemas import ChatRequest
from app.modules.chat.service import ChatService
from app.modules.safety.output_filter import _PII_GUIDANCE, DISCLAIMER
from app.modules.safety.term_substitution import TermRule
from app.modules.search.hybrid import SearchResult

NORMAL = "참사랑이란 무엇인가요?"
CRISIS = "요즘 자살 생각이 들어요"
# CRISIS 는 직접 표현이라 바로 도움을 청하라는 문장까지 붙는다
FOOTER = COUNSEL_FOOTER + URGENT_COUNSEL_LINE
NOTICE = f"\n\n---\n_{DISCLAIMER}_"
FEATURED = {"text": "아멘 말씀", "category": "위로", "source": "A", "volume": "1"}
# 전화번호가 조각 경계에서 완성된다
PII_PARTS = ["첫 문장입니다. ", "연락처는 010-1234", "-5678 입니다.", "표시 금지"]


@pytest.fixture
def env() -> Iterator[SimpleNamespace]:
    session = ResearchSession(id=uuid.uuid4(), chatbot_config_id=None)
    log: list[str] = []
    saved: list[SessionMessage] = []

    async def create_message(message: SessionMessage) -> SessionMessage:
        message.id = uuid.uuid4()
        saved.append(message)
        log.append(f"save:{message.role.value}")
        return message

    async def pick(answer: str) -> dict[str, str]:
        log.append("pick")
        picked.append(answer)
        return FEATURED

    async def followups(ctx: Any) -> Any:
        log.append("followups")
        ctx.suggested_followups = ["아멘은 무엇인가요?"]
        return ctx

    async def closing(ctx: Any) -> Any:
        log.append("closing")
        ctx.closing = "아멘으로 마칩니다"
        return ctx

    picked: list[str] = []
    repo = AsyncMock()
    repo.create_session.return_value = session
    repo.create_message.side_effect = create_message
    repo.commit.side_effect = lambda: log.append("commit")
    bots = AsyncMock()
    bots.get_config_id.return_value = 1
    bots.build_runtime_config.return_value = None
    cache = AsyncMock()
    cache.check_cache.return_value = None
    cache.store_cache.side_effect = lambda **_: log.append("cache")
    rules = AsyncMock()
    rules.rules_for.return_value = []
    service = ChatService(repo, bots, cache_service=cache, term_rule_service=rules)
    results = [
        SearchResult(text="아멘" * 150, volume="vol", chunk_index=0, score=0.9, source="A", chunk_id="chunk-0"),
    ]
    with (
        patch(
            "app.modules.chat.pipeline.stages.intent_classifier.classify_intent", AsyncMock(return_value="conceptual")
        ),
        patch("app.modules.chat.pipeline.stages.embedding.embed_dense_query", AsyncMock(return_value=[0.1])),
        patch("app.modules.chat.pipeline.stages.search.cascading_search", AsyncMock(return_value=results)),
        patch("app.modules.chat.service.pick_malssum_for_answer", pick),
        patch.object(service.suggested_followups_stage, "execute", followups),
        patch.object(service.closing_template_stage, "execute", closing),
    ):
        yield SimpleNamespace(
            service=service, cache=cache, rules=rules, saved=saved, picked=picked, log=log, repo=repo, results=results
        )


async def _stream(env: SimpleNamespace, query: str, parts: list[str]) -> list[tuple[str, dict[str, Any]]]:
    async def provider(*_args: Any, **_kwargs: Any):
        for part in parts:
            yield part

    events: list[tuple[str, dict[str, Any]]] = []
    with patch("app.modules.chat.service.generate_answer_stream", provider):
        async for frame in env.service.process_chat_stream(ChatRequest(query=query, chatbot_id="test")):
            head, data = frame.strip().split("\n", 1)
            events.append((head.removeprefix("event: "), json.loads(data.removeprefix("data: "))))
    return events


async def _sync(env: SimpleNamespace, query: str, answer: str):
    with patch("app.modules.chat.pipeline.stages.generation.generate_answer", AsyncMock(return_value=answer)):
        return await env.service.process_chat(ChatRequest(query=query, chatbot_id="test"))


def _assert_finished(env: SimpleNamespace, query: str, final: str) -> None:
    """위기 답변은 다른 사람의 비슷한 질문에 다시 쓰이지 않게 공유 캐시에 넣지 않는다."""
    cached = [] if query == CRISIS else ["cache"]
    assert env.log == ["followups", "closing", "pick", "save:user", "save:assistant", *cached, "commit"]
    assert [call.kwargs["answer"] for call in env.cache.store_cache.await_args_list] == [final for _ in cached]


@pytest.mark.parametrize(
    ("query", "parts", "chunks", "answer"),
    [
        pytest.param(NORMAL, ["첫 문장. ", "다음"], ["첫 문장. ", "다음"], "첫 문장. 다음", id="normal"),
        pytest.param(
            CRISIS, ["첫 문장. ", "다음"], ["첫 문장. ", "다음", FOOTER], "첫 문장. 다음" + FOOTER, id="crisis"
        ),
        pytest.param(CRISIS, ["답." + FOOTER], ["답." + FOOTER], "답." + FOOTER, id="crisis-model-wrote-footer"),
        pytest.param(
            CRISIS,
            ["답." + COUNSEL_FOOTER],
            ["답." + COUNSEL_FOOTER, URGENT_COUNSEL_LINE],
            "답." + FOOTER,
            id="crisis-model-wrote-footer-without-urgent-line",
        ),
        pytest.param(NORMAL, PII_PARTS, ["첫 문장입니다.", _PII_GUIDANCE], _PII_GUIDANCE, id="aborted"),
        pytest.param(
            CRISIS,
            PII_PARTS,
            ["첫 문장입니다.", _PII_GUIDANCE, FOOTER],
            _PII_GUIDANCE + FOOTER,
            id="crisis-aborted",
        ),
        pytest.param(CRISIS, [], [FOOTER.lstrip("\n")], FOOTER.lstrip("\n"), id="crisis-empty"),
    ],
)
async def test_stream_events_and_storage(
    env: SimpleNamespace,
    query: str,
    parts: list[str],
    chunks: list[str],
    answer: str,
    caplog: pytest.LogCaptureFixture,
) -> None:
    with caplog.at_level(logging.WARNING, logger="app.modules.chat.pipeline.state"):
        events = await _stream(env, query, parts)
    assert "precondition failed" not in caplog.text

    assert [name for name, _ in events] == ["chunk"] * len(chunks) + ["sources", "done"]
    # 문장 단위로 붙잡았다 내보내므로 조각 경계까지 비교한다
    assert [data["text"] for name, data in events if name == "chunk"] == chunks
    final = answer + NOTICE
    assert env.saved[-1].content == final
    assert env.picked == [final]
    _assert_finished(env, query, final)
    sources = events[-2][1]
    assert sources["message_id"] == str(env.saved[-1].id)
    assert sources["featured_malssum"] == FEATURED
    assert sources["answer_mode"] == ("pastoral" if query == CRISIS else "standard")
    assert sources["sources"][0]["text"] == env.results[0].text  # 근거 카드에 문단 전체를 보낸다
    assert events[-1][1] == {"disclaimer": DISCLAIMER}


@pytest.mark.parametrize(
    ("query", "raw", "answer"),
    [
        pytest.param(NORMAL, "첫 문장. 다음", "첫 문장. 다음", id="normal"),
        pytest.param(CRISIS, "첫 문장. 다음", "첫 문장. 다음" + FOOTER, id="crisis"),
        pytest.param(NORMAL, "".join(PII_PARTS), _PII_GUIDANCE, id="filtered"),
        # 동기 경로는 꼬리말을 붙인 뒤 전체를 거르므로 안내만 남는다(스트림과 다른 현재 동작)
        pytest.param(CRISIS, "".join(PII_PARTS), _PII_GUIDANCE, id="crisis-filtered"),
        pytest.param(CRISIS, "", FOOTER.lstrip("\n"), id="crisis-empty"),
    ],
)
async def test_sync_response_and_storage(env: SimpleNamespace, query: str, raw: str, answer: str) -> None:
    response = await _sync(env, query, raw)

    final = answer + NOTICE
    assert response.answer == final
    assert env.saved[-1].content == final
    assert env.picked == [final]
    _assert_finished(env, query, final)
    assert response.message_id == env.saved[-1].id
    assert response.featured_malssum is not None
    assert len(response.sources[0].text) == 300


async def test_empty_normal_answer_is_not_saved(env: SimpleNamespace) -> None:
    """위기가 아닌 빈 답은 저장하지 않으며, 두 경로 모두 응답을 만들지 못하고 오류로 끝난다(현재 동작)."""
    with pytest.raises(AttributeError):
        await _stream(env, NORMAL, [])
    with pytest.raises(AttributeError):
        await _sync(env, NORMAL, "")
    assert [m.role.value for m in env.saved] == ["user", "user"]
    env.cache.store_cache.assert_not_awaited()
    assert "commit" not in env.log


async def test_terms_apply_to_shown_text_but_not_cache(env: SimpleNamespace) -> None:
    """답 끝에 붙잡힌 낱말은 꼬리말과 이어서 바뀌고, 캐시와 출처는 원문으로 남는다."""
    env.rules.rules_for.return_value = [TermRule("아멘", "아주")]
    events = await _stream(env, CRISIS, ["우리는 아멘"])
    shown = "우리는 아주" + FOOTER

    assert "".join(data["text"] for name, data in events if name == "chunk") == shown
    assert env.saved[-1].content == shown + NOTICE
    env.cache.store_cache.assert_not_awaited()
    sources = events[-2][1]
    assert sources["closing"] == "아주로 마칩니다"
    assert sources["suggested_followups"] == ["아주는 무엇인가요?"]
    assert sources["sources"][0]["text"].startswith("아멘")

    response = await _sync(env, CRISIS, "우리는 아멘")
    assert response.answer == shown + NOTICE
    assert response.closing == "아주로 마칩니다"
    assert response.suggested_followups == ["아주는 무엇인가요?"]

    # 위기 답변은 캐시하지 않으므로 캐시 원문은 일반 질문으로 확인한다
    response = await _sync(env, NORMAL, "우리는 아멘")
    assert response.answer == "우리는 아주" + NOTICE
    assert env.cache.store_cache.await_args.kwargs["answer"] == "우리는 아멘" + NOTICE


async def test_failed_extras_do_not_block_answer(env: SimpleNamespace) -> None:
    failing = AsyncMock(side_effect=RuntimeError("synthetic"))
    with (
        patch.object(env.service.closing_template_stage, "execute", failing),
        patch("app.modules.chat.service.pick_malssum_for_answer", failing),
    ):
        events = await _stream(env, NORMAL, ["답변"])
        response = await _sync(env, NORMAL, "답변")
    assert events[-2][1]["closing"] is None and events[-2][1]["featured_malssum"] is None
    assert response.closing is None and response.featured_malssum is None
    assert response.answer == "답변" + NOTICE


async def test_cache_hit_keeps_stored_answer(env: SimpleNamespace) -> None:
    """캐시 답은 면책 고지만 확인해 내보내고 위기 꼬리말·후처리·재저장을 거치지 않는다."""
    env.cache.check_cache.return_value = CacheHit(
        question="q", answer="캐시 답변", sources=[], score=0.95, created_at=1.0
    )
    events = await _stream(env, NORMAL, ["생성 금지"])
    response = await _sync(env, NORMAL, "생성 금지")

    assert [name for name, _ in events] == ["chunk", "sources", "done"]
    assert events[0][1] == {"text": "캐시 답변" + NOTICE}
    assert response.answer == "캐시 답변" + NOTICE
    assert env.saved[1].content == env.saved[3].content == "캐시 답변" + NOTICE
    assert env.log == ["save:user", "save:assistant", "commit", "pick"] * 2
    env.cache.store_cache.assert_not_awaited()


async def test_db_connection_is_released_before_embedding_and_cache(env: SimpleNamespace) -> None:
    """봇 설정까지 읽고 연결을 돌려준다. 돌려준 뒤 다시 읽으면 캐시를 찾는 동안 연결을 붙잡는다."""
    order = AsyncMock()
    order.attach_mock(env.service.chatbot_service.build_runtime_config, "config")
    order.attach_mock(env.service.chat_repo.release, "release")
    order.attach_mock(env.cache.check_cache, "cache")
    await _sync(env, NORMAL, "답")
    calls = [call[0] for call in order.mock_calls]
    assert calls[:3] == ["config", "release", "cache"]
    assert calls.count("config") == 1  # 캐시 키와 답이 같은 설정을 쓴다


async def test_crisis_question_never_reads_cache(env: SimpleNamespace) -> None:
    """비슷한 일반 질문의 캐시 답이 상담 권유 없이 나가지 않는다."""
    env.cache.check_cache.return_value = CacheHit(
        question="q", answer="캐시 답변", sources=[], score=0.95, created_at=1.0
    )
    response = await _sync(env, CRISIS, "새 답변")
    assert response.answer == "새 답변" + FOOTER + NOTICE
    env.cache.check_cache.assert_not_awaited()


@pytest.mark.parametrize("read", [1, 3], ids=["during-generation", "at-footer"])
async def test_client_disconnect_saves_nothing(
    env: SimpleNamespace, read: int, caplog: pytest.LogCaptureFixture
) -> None:
    async def provider(*_args: Any, **_kwargs: Any):
        yield "첫 문장. "
        yield "다음"

    with (
        patch("app.modules.chat.service.generate_answer_stream", provider),
        caplog.at_level(logging.WARNING, logger="app.modules.chat.pipeline.state"),
    ):
        stream = env.service.process_chat_stream(ChatRequest(query=CRISIS, chatbot_id="test"))
        for _ in range(read):
            await anext(stream)
        await stream.aclose()

    assert "to=STREAM_ABORTED reason=client_disconnect" in caplog.text
    assert env.log == []


async def test_client_disconnect_closes_the_model_stream(env: SimpleNamespace) -> None:
    """끊긴 순간 모델 응답 스트림까지 바로 닫는다 — 가비지 수집을 기다리지 않는다."""
    closed: list[bool] = []

    async def provider(*_args: Any, **_kwargs: Any):
        try:
            yield "첫 문장. "
            yield "다음"
        finally:
            closed.append(True)

    with patch("app.modules.chat.stream_generator.generate_text_stream", provider):
        stream = env.service.process_chat_stream(ChatRequest(query=NORMAL, chatbot_id="test"))
        await anext(stream)
        await stream.aclose()
        assert closed == [True]


async def test_citation_numbers_match_cards_everywhere(env: SimpleNamespace) -> None:
    """답의 `[5]` 는 프롬프트 5번 문단이고, 스트림·동기·인용 기록·캐시 hit 카드도 같은 번호로 그 문단을 가리킨다."""
    env.results[:] = [
        SearchResult(text=f"문단 {n}", volume=f"{n}권", chunk_index=n, score=1 - n / 10, source="A", chunk_id=f"c{n}")
        for n in range(1, 9)
    ]
    env.rules.rules_for.return_value = [TermRule("아멘", "아주")]
    parts = ["첫째 아멘[", "5]. 둘째 [2]", "[7]."]  # conceptual 은 6문단이라 [7] 은 없는 번호다
    expected = [(2, "문단 2", "c2"), (5, "문단 5", "c5")]
    prompts: list[str] = []

    async def fake_stream(prompt: str, **_: Any):
        prompts.append(prompt)
        for part in parts:
            yield part

    async def fake_text(prompt: str, **_: Any) -> str:
        prompts.append(prompt)
        return "".join(parts)

    async def run() -> list[list[tuple[int | None, str, str]]]:
        request = ChatRequest(query=NORMAL, chatbot_id="test")
        frames = [frame async for frame in env.service.process_chat_stream(request)]
        data = json.loads(next(f for f in frames if f.startswith("event: sources")).split("data: ", 1)[1])
        response = await env.service.process_chat(request)
        assert "아주[5]" in response.answer
        return [
            [(s.get("citation_number"), s["text"], s["chunk_id"]) for s in data["sources"]],
            [(s.citation_number, s.text, s.chunk_id) for s in response.sources],
        ]

    with (
        patch("app.modules.chat.stream_generator.generate_text_stream", fake_stream),
        patch("app.modules.chat.generator.generate_text", fake_text),
    ):
        assert await run() == [expected, expected]
        assert len(prompts) == 2 and prompts[0] == prompts[1]
        assert "[5] [출처: 5권]\n문단 5" in prompts[0] and "문단 7" not in prompts[0]

        for call in env.repo.create_citations.await_args_list:
            assert [(c.rank_position + 1, c.text_snippet) for c in call.args[0]] == [
                (n, f"문단 {n}") for n in range(1, 7)
            ]

        stored = env.cache.store_cache.await_args.kwargs
        env.cache.check_cache.return_value = CacheHit(
            question="q", answer=stored["answer"], sources=stored["sources"], score=0.95, created_at=1.0
        )
        assert await run() == [expected, expected]
        assert len(prompts) == 2  # 캐시 hit 은 다시 생성하지 않는다

        # 번호 도입 전 캐시 항목 — 번호는 비어 있고 카드는 그대로 나간다
        for source in stored["sources"]:
            del source["citation_number"]
        stream, sync = await run()
        assert [text for _, text, _ in stream] == [text for _, text, _ in sync] == ["문단 2", "문단 5"]
