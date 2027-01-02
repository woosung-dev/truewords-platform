"""ChatbotService 단위 테스트 (DB 없이 mock)."""

import uuid
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi import HTTPException
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.chatbot.models import ChatbotConfig
from app.modules.chatbot.schemas import (
    SearchTierSchema,
    SearchTiersConfig,
)
from app.modules.chatbot.service import ChatbotService


@pytest.fixture
def mock_repo():
    return AsyncMock()


@pytest.fixture
def service(mock_repo):
    return ChatbotService(repo=mock_repo)


# --- get_by_id ---


@pytest.mark.asyncio
async def test_get_by_id_returns_config(service, mock_repo):
    config_id = uuid.uuid4()
    mock_config = MagicMock(spec=ChatbotConfig)
    mock_repo.get_by_id.return_value = mock_config

    result = await service.get_by_id(config_id)
    assert result is mock_config
    mock_repo.get_by_id.assert_called_once_with(config_id)


@pytest.mark.asyncio
async def test_get_by_id_raises_404_when_not_found(service, mock_repo):
    mock_repo.get_by_id.return_value = None
    with pytest.raises(HTTPException) as exc_info:
        await service.get_by_id(uuid.uuid4())
    assert exc_info.value.status_code == 404


# --- list_paginated ---


@pytest.mark.asyncio
async def test_list_paginated(service, mock_repo):
    mock_repo.list_paginated.return_value = []
    mock_repo.count_all.return_value = 0

    items, total = await service.list_paginated(limit=20, offset=0)

    assert items == []
    assert total == 0
    mock_repo.list_paginated.assert_called_once_with(limit=20, offset=0, active_only=False)
    mock_repo.count_all.assert_called_once_with(active_only=False)


@pytest.mark.asyncio
async def test_list_paginated_active_only_filters_before_paging():
    """비활성이 첫 페이지를 다 채워도 활성 챗봇은 활성 목록 첫 페이지에 나온다(재현)."""
    from datetime import timedelta

    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import StaticPool
    from sqlmodel import SQLModel

    from app.core.common.clock import utcnow
    from app.modules.chatbot.repository import ChatbotRepository

    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[SQLModel.metadata.tables["chatbot_configs"]])
    now = utcnow()
    async with AsyncSession(engine, expire_on_commit=False) as session:
        # 가장 오래된 1개만 활성 → created_at DESC 전체 목록에선 21번째(2쪽)
        session.add(
            ChatbotConfig(chatbot_id="active", display_name="활성", is_active=True, created_at=now - timedelta(days=30))
        )
        for i in range(20):
            session.add(
                ChatbotConfig(
                    chatbot_id=f"off-{i}",
                    display_name=f"비활성 {i}",
                    is_active=False,
                    created_at=now - timedelta(days=i),
                )
            )
        await session.commit()

        service = ChatbotService(ChatbotRepository(session))
        all_items, all_total = await service.list_paginated(limit=20, offset=0)
        active_items, active_total = await service.list_paginated(limit=20, offset=0, active_only=True)

    await engine.dispose()
    assert all_total == 21 and all(not c.is_active for c in all_items)
    assert active_total == 1
    assert [c.chatbot_id for c in active_items] == ["active"]


# --- list_active ---


@pytest.mark.asyncio
async def test_list_active_calls_repo(service, mock_repo):
    mock_repo.list_active.return_value = []
    result = await service.list_active()
    mock_repo.list_active.assert_called_once()
    assert result == []


# --- SearchTierSchema 검증 ---


def test_search_tier_schema_valid():
    tier = SearchTierSchema(sources=["A", "B"], min_results=3, score_threshold=0.75)
    assert tier.sources == ["A", "B"]
    assert tier.min_results == 3
    assert tier.score_threshold == 0.75


def test_search_tier_schema_defaults():
    tier = SearchTierSchema(sources=["A"])
    assert tier.min_results == 3
    assert tier.score_threshold == 0.1


def test_search_tier_schema_invalid_min_results():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchTierSchema(sources=["A"], min_results=0)


def test_search_tier_schema_invalid_min_results_too_high():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchTierSchema(sources=["A"], min_results=21)


def test_search_tier_schema_invalid_score_threshold_low():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchTierSchema(sources=["A"], score_threshold=-0.1)


def test_search_tier_schema_invalid_score_threshold_high():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchTierSchema(sources=["A"], score_threshold=1.1)


def test_search_tier_schema_empty_sources():
    from pydantic import ValidationError

    with pytest.raises(ValidationError):
        SearchTierSchema(sources=[])


def test_search_tiers_config_empty_tiers():
    config = SearchTiersConfig(tiers=[])
    assert config.tiers == []


def test_search_tiers_config_query_rewrite_default():
    # 기본 OFF — 키 없는 봇의 런타임 해석과 같은 값이어야 한다 (생성·표시·런타임 대칭).
    config = SearchTiersConfig(tiers=[])
    assert config.query_rewrite_enabled is False
    assert config.rerank_enabled is True


def test_search_tiers_config_query_rewrite_enabled():
    config = SearchTiersConfig(tiers=[], query_rewrite_enabled=True)
    assert config.query_rewrite_enabled is True


def test_search_tiers_config_valid():
    config = SearchTiersConfig(
        tiers=[
            SearchTierSchema(sources=["A"], min_results=3, score_threshold=0.75),
            SearchTierSchema(sources=["B", "C"], min_results=2, score_threshold=0.60),
        ]
    )
    assert len(config.tiers) == 2
