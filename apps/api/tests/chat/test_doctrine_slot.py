"""해설서 자리 — 고민이 섞이지 않은 질문에만 해설서 문단을 답의 근거로 더하고, 번호를 다른 문단과 이어서 붙인다."""

from __future__ import annotations

from unittest.mock import AsyncMock, patch

import pytest

from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.generation import GenerationStage
from app.modules.chat.pipeline.stages.search import DOCTRINE_VOLUME, SearchStage
from app.modules.chat.schemas import ChatRequest
from app.modules.chatbot.runtime_config import (
    ChatbotRuntimeConfig,
    GenerationConfig,
    RetrievalConfig,
    SearchModeConfig,
)
from app.modules.search.hybrid import SearchResult
from app.modules.search.intent_classifier import Intent

SEARCH = "app.modules.chat.pipeline.stages.search"


def _result(chunk_id: str, volume: str = "말씀선집 001권") -> SearchResult:
    return SearchResult(text=f"본문 {chunk_id}", volume=volume, chunk_index=0, score=0.5, chunk_id=chunk_id)


HAESEOL = [_result("h1", DOCTRINE_VOLUME), _result("h2", DOCTRINE_VOLUME)]


async def _search(
    *, enabled=True, intent: Intent | None = "conceptual", query="독생녀가 뭐예요?", found=None, doctrine=None
):
    ctx = ChatContext(request=ChatRequest(query=query), query_embedding=[0.1], intent=intent)
    ctx.runtime_config = ChatbotRuntimeConfig(
        chatbot_id="t",
        name="t",
        search=SearchModeConfig(mode="weighted"),
        generation=GenerationConfig(system_prompt="t"),
        retrieval=RetrievalConfig(doctrine_slot_enabled=enabled),
    )
    main = [_result("m1")] if found is None else found
    doctrine_search = doctrine or AsyncMock(return_value=HAESEOL)
    with (
        patch(f"{SEARCH}.weighted_search", AsyncMock(return_value=main)),
        patch(f"{SEARCH}.fallback_search", AsyncMock(return_value=([], "none"))),
        patch(f"{SEARCH}.hybrid_search", doctrine_search),
    ):
        return await SearchStage(default_tiers=[]).execute(ctx), doctrine_search


@pytest.mark.parametrize("intent", ["conceptual", "reasoning", "factoid", None])
async def test_adds_passages_found_only_inside_the_commentary(intent) -> None:
    ctx, search = await _search(intent=intent)

    assert ctx.doctrine_results == HAESEOL
    assert search.await_args_list[0].kwargs["volume_filter"] == [DOCTRINE_VOLUME]
    # 검색 결과 목록은 그대로다.
    assert [r.chunk_id for r in ctx.results] == ["m1"]


@pytest.mark.parametrize(
    "case",
    [
        {"enabled": False},
        {"intent": "life", "query": "남편과 자꾸 다퉈요"},
        {"intent": "mixed", "query": "제가 자꾸 아픈 게 조상의 죄 때문인가요?"},
        {"intent": "conceptual", "query": "요즘 너무 우울해요"},
        {"found": []},
    ],
    ids=["꺼진 봇", "고민", "고민이 섞인 교리 질문", "정서 키워드", "찾은 말씀 없음"],
)
async def test_does_not_search_the_commentary(case) -> None:
    ctx, search = await _search(**case)

    assert ctx.doctrine_results == []
    search.assert_not_awaited()


async def test_answer_goes_on_when_commentary_search_fails() -> None:
    ctx, _ = await _search(doctrine=AsyncMock(side_effect=RuntimeError("qdrant")))

    assert [r.chunk_id for r in ctx.results] == ["m1"]
    assert ctx.doctrine_results == []


async def test_commentary_survives_the_smallest_context_slice() -> None:
    """추론 질문은 문단을 4개만 넣는다. 해설 문단은 그 뒤에 붙고, 이미 든 문단은 두 번 넣지 않는다."""
    ctx, _ = await _search(intent="reasoning", found=[*[_result(f"m{i}") for i in range(3)], HAESEOL[0], _result("m9")])

    assert [r.chunk_id for r in ctx.context_results] == ["m0", "m1", "m2", "h1", "h2"]

    with patch("app.modules.chat.pipeline.stages.generation.generate_answer", AsyncMock(return_value="답")) as generate:
        await GenerationStage().execute(ctx)
    assert generate.await_args_list[0].args[1] == ctx.context_results


async def test_cited_commentary_gets_the_card_with_the_same_number() -> None:
    """답의 `[n]` 과 카드 번호가 같아야 한다. 인용이 없으면 카드는 앞쪽 말씀 문단이다."""
    ctx, _ = await _search(intent="reasoning", found=[_result(f"m{i}") for i in range(5)])

    ctx.answer = "말씀입니다 [1]. 뜻은 이렇습니다 [5]."
    assert [(n, r.chunk_id) for n, r in ctx.cited_sources] == [(1, "m0"), (5, "h1")]

    ctx.answer = "번호 없는 답"
    assert [r.chunk_id for _, r in ctx.cited_sources] == ["m0", "m1", "m2"]
