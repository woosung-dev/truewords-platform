"""답을 기다리는 동안 DB 커넥션을 쥐지 않는지 — 쥐면 질문 십여 개가 풀을 비워 전체 API 가 멈춘다."""

import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import AsyncAdaptedQueuePool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.chat.models import AnswerCitation, MessageRole, ResearchSession, SearchEvent, SessionMessage
from app.modules.chat.repository import ChatRepository
from app.modules.chat.schemas import ChatRequest
from app.modules.chat.service import ChatService
from app.modules.identity.models import User
from app.modules.identity.repository import lock_against_deletion
from app.modules.search.hybrid import SearchResult

TABLES = [ResearchSession, SessionMessage, SearchEvent, AnswerCitation, User]


@pytest.mark.asyncio
@pytest.mark.parametrize("fails", [False, True])
async def test_no_connection_is_held_while_waiting_for_outside_calls(tmp_path, fails: bool):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/chat.db", poolclass=AsyncAdaptedQueuePool)
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in TABLES])
    pool = engine.pool
    assert isinstance(pool, AsyncAdaptedQueuePool)
    held: dict[str, int] = {}

    async def embed(*args, **kwargs):
        held["embed"] = pool.checkedout()
        return [0.1] * 3072

    async def classify(*args, **kwargs):
        held["intent"] = pool.checkedout()
        return "conceptual"

    async def search(*args, **kwargs):
        held["search"] = pool.checkedout()
        return [SearchResult(text="말씀", volume="1", chunk_index=0, score=0.9, source="A", chunk_id="chunk-0")]

    async def generate(*args, **kwargs):
        held["generate"] = pool.checkedout()
        yield "참사랑은 "
        if fails:
            raise RuntimeError("생성 실패")
        yield "사랑입니다."

    async with AsyncSession(engine, expire_on_commit=False) as session:
        chatbots = MagicMock()

        async def runtime_config(*args, **kwargs):
            await session.execute(select(ResearchSession))  # 실제로는 봇 설정 조회 — 커넥션을 다시 잡는다
            return None

        chatbots.get_config_id = AsyncMock(return_value=None)
        chatbots.build_runtime_config = runtime_config
        service = ChatService(chat_repo=ChatRepository(session, lock_against_deletion), chatbot_service=chatbots)
        with (
            patch("app.modules.chat.pipeline.stages.embedding.embed_dense_query", embed),
            patch("app.modules.chat.pipeline.stages.intent_classifier.classify_intent", classify),
            patch("app.modules.chat.pipeline.stages.search.cascading_search", search),
            patch("app.modules.chat.service.generate_answer_stream", generate),
        ):
            try:
                async for _ in service.process_chat_stream(ChatRequest(query="참사랑이란?"), uuid.uuid4()):
                    pass
            except RuntimeError:
                assert fails
        assert held == {"embed": 0, "intent": 0, "search": 0, "generate": 0}
        await session.rollback()
        roles = [m.role for m in (await session.execute(select(SessionMessage))).scalars()]
        # 답을 못 만든 질문은 남지 않는다
        assert roles == ([] if fails else [MessageRole.USER, MessageRole.ASSISTANT])
    await engine.dispose()
