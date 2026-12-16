"""로그인 없이 부르는 GET /chatbots 가 운영 설정을 내보내지 않는지 검증."""

from __future__ import annotations

from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient

from app.modules.chatbot.dependencies import get_chatbot_service
from app.modules.chatbot.models import ChatbotConfig
from app.modules.chatbot.router import router


@pytest.mark.asyncio
async def test_public_chatbot_list_hides_prompt_and_search_settings() -> None:
    config = ChatbotConfig(
        chatbot_id="malssum",
        display_name="말씀 챗봇",
        description="말씀을 찾아 드립니다",
        system_prompt="비공개 시스템 프롬프트",
        persona_name="안내자",
        search_tiers={"tiers": [{"sources": ["A"], "min_results": 3, "score_threshold": 0.1}]},
        suggested_questions=["질문 하나"],
    )
    service = AsyncMock()
    service.list_active = AsyncMock(return_value=[config])

    app = FastAPI()
    app.include_router(router)
    app.dependency_overrides[get_chatbot_service] = lambda: service

    async with AsyncClient(transport=ASGITransport(app=app), base_url="http://test") as client:
        resp = await client.get("/chatbots")

    assert resp.status_code == 200
    [item] = resp.json()
    assert "system_prompt" not in item
    assert "search_tiers" not in item
    # 필드가 새로 붙어 공개 응답으로 새지 않도록 허용 목록과 정확히 맞춘다.
    assert set(item) == {"chatbot_id", "display_name", "description"}
    assert item["chatbot_id"] == "malssum"
