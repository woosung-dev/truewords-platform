"""CacheCheckStage 단위 테스트."""

from __future__ import annotations

from unittest.mock import AsyncMock, MagicMock, patch

import pytest

from app.modules.cache.schemas import CacheHit
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.pipeline.stages.cache_check import CacheCheckStage
from app.modules.chat.schemas import ChatRequest


def _make_hit(answer: str = "원본 답변") -> CacheHit:
    return CacheHit(
        question="질문",
        answer=answer,
        sources=[{"volume": "1권", "text": "본문", "score": 0.9, "source": "A"}],
        score=0.95,
        created_at=1700000000.0,
    )


class TestCacheCheckStage:
    @pytest.mark.asyncio
    async def test_followup_turn_skips_cache_lookup(self) -> None:
        """멀티턴 — 후속 턴(ctx.history 존재)은 문맥 의존 질문이라 캐시 조회 스킵."""
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=_make_hit())
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(request=ChatRequest(query="그럼 그건 어떻게 하나요?"))
        ctx.query_embedding = [0.1] * 1536
        ctx.history = [MagicMock()]

        result = await stage.execute(ctx)

        assert result.cache_hit is False
        cache_service.check_cache.assert_not_awaited()

    @pytest.mark.asyncio
    async def test_no_op_when_no_cache_service(self) -> None:
        stage = CacheCheckStage(cache_service=None)
        ctx = ChatContext(request=ChatRequest(query="q"))
        ctx.query_embedding = [0.1] * 1536

        result = await stage.execute(ctx)
        assert result.cache_hit is False
        assert result.cache_response is None

    @pytest.mark.asyncio
    async def test_sets_cache_hit_on_match(self) -> None:
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=_make_hit())
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(request=ChatRequest(query="q", chatbot_id="cid"))
        ctx.query_embedding = [0.1] * 1536

        with patch(
            "app.modules.chat.pipeline.stages.cache_check.apply_safety_layer",
            new_callable=AsyncMock,
            return_value="안전 답변",
        ):
            result = await stage.execute(ctx)

        assert result.cache_hit is True
        assert result.cache_response is not None
        assert result.cache_response.answer == "안전 답변"
        # corpus_updated_at 이 None 또는 0.0 이면 cache 가 corpus 검증 생략 (모든
        # cache valid). ChatContext 기본값 0.0 → `or None` 처리되어 None 전달.
        # answer_mode 는 #11 fix 로 항상 cache key 에 포함된다.
        # ChatRequest 기본값 None → service 레이어에서 ""로 정규화되어 매칭.
        cache_service.check_cache.assert_awaited_once_with(
            [0.1] * 1536,
            "cid",
            corpus_updated_at=None,
            answer_mode=None,
            prompt_version="",
        )

    @pytest.mark.asyncio
    async def test_applies_safety_layer(self) -> None:
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=_make_hit("raw"))
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(request=ChatRequest(query="q"))
        ctx.query_embedding = [0.1] * 1536

        with patch(
            "app.modules.chat.pipeline.stages.cache_check.apply_safety_layer",
            new_callable=AsyncMock,
            return_value="raw + DISCLAIMER",
        ) as safety:
            await stage.execute(ctx)
            safety.assert_awaited_once_with("raw", skip_address=True)

    @pytest.mark.parametrize(
        ("answer", "kept"),
        [("천정궁은 경기 가평군 설악면 송산리에 있습니다.", True), ("연락처는 010-1234-5678 입니다.", False)],
    )
    @pytest.mark.asyncio
    async def test_cached_address_is_kept_but_phone_is_blocked(self, answer, kept) -> None:
        """주소는 저장할 때 근거 문단으로 이미 판정했다. 다른 개인정보는 꺼낼 때도 막는다."""
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=_make_hit(answer))
        ctx = ChatContext(request=ChatRequest(query="q"), query_embedding=[0.1])

        result = await CacheCheckStage(cache_service=cache_service).execute(ctx)

        assert result.cache_response is not None
        assert result.cache_response.answer.startswith(answer) is kept

    @pytest.mark.asyncio
    async def test_no_hit_passes_through(self) -> None:
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=None)
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(request=ChatRequest(query="q"))
        ctx.query_embedding = [0.1] * 1536

        result = await stage.execute(ctx)
        assert result.cache_hit is False
        assert result.cache_response is None

    @pytest.mark.asyncio
    async def test_passes_persona_keys_to_cache_lookup(self) -> None:
        """#11 — answer_mode 가 cache key 로 전달되어야 한다.

        다른 페르소나 설정에서 동일 질문에 동일 답변을 반환하는 결함을 막는다.
        (v3 개편 2026-05-14: theological_emphasis 폐기.)
        """
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock(return_value=None)
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(
            request=ChatRequest(
                query="q",
                chatbot_id="cid",
                answer_mode="beginner",
            )
        )
        ctx.query_embedding = [0.1] * 1536
        ctx.prompt_version = "v1"

        await stage.execute(ctx)

        cache_service.check_cache.assert_awaited_once_with(
            [0.1] * 1536,
            "cid",
            corpus_updated_at=None,
            answer_mode="beginner",
            prompt_version="v1",
        )

    @pytest.mark.asyncio
    async def test_skips_when_no_query_embedding(self) -> None:
        cache_service = MagicMock()
        cache_service.check_cache = AsyncMock()
        stage = CacheCheckStage(cache_service=cache_service)
        ctx = ChatContext(request=ChatRequest(query="q"))
        # query_embedding=None

        result = await stage.execute(ctx)
        assert result.cache_hit is False
        cache_service.check_cache.assert_not_awaited()
