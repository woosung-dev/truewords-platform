"""인용 원문보기 endpoint 테스트 (P0-B + B1 ACL).

PoC 정리 (2026-04-29) — P1-B 4중 메타 제거 후 단순 텍스트 응답 검증.
"""

from __future__ import annotations

from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI
from httpx import ASGITransport, AsyncClient
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.chatbot.dependencies import get_chatbot_service
from app.modules.datasource.chunks_router import chunks_router, get_full_text_volumes
from app.modules.datasource.dependencies import get_qdrant_service
from app.modules.datasource.schemas import SourceChunkDetail


def _runtime_with_sources(*sources: str):
    """SearchModeConfig.tiers[*].sources 만 mock — ACL 검증에 필요한 attr 만."""
    tier = SimpleNamespace(sources=list(sources))
    search = SimpleNamespace(tiers=[tier], weighted_sources=[])
    return SimpleNamespace(search=search)


def _make_app(
    qdrant_service: object,
    chatbot_runtime_config: object | None = None,
    full_text_volumes: frozenset[str] = frozenset({"347권", "999권"}),
) -> FastAPI:
    app = FastAPI()
    app.include_router(chunks_router)
    app.dependency_overrides[get_qdrant_service] = lambda: qdrant_service
    app.dependency_overrides[get_full_text_volumes] = lambda: set(full_text_volumes)

    chatbot_service = AsyncMock()
    chatbot_service.build_runtime_config = AsyncMock(return_value=chatbot_runtime_config)
    app.dependency_overrides[get_chatbot_service] = lambda: chatbot_service
    return app


@pytest.mark.asyncio
async def test_get_chunk_returns_detail_when_chatbot_allows_source() -> None:
    service = AsyncMock()
    service.get_chunk_detail = AsyncMock(
        return_value=SourceChunkDetail(
            chunk_id="abc-123",
            text="참사랑은 위함을 위함을 본질로 합니다.",
            volume="347권",
            sources=["A"],
        )
    )
    app = _make_app(service, _runtime_with_sources("A", "B"))
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/abc-123?chatbot_id=cb1")
    assert resp.status_code == 200
    body = resp.json()
    assert body["chunk_id"] == "abc-123"
    assert body["volume"] == "347권"
    assert body["text"].startswith("참사랑은")


@pytest.mark.asyncio
async def test_get_chunk_403_when_chatbot_lacks_source() -> None:
    """청크 source 가 chatbot 의 허용 source 밖이면 403."""
    service = AsyncMock()
    service.get_chunk_detail = AsyncMock(
        return_value=SourceChunkDetail(
            chunk_id="d-secret",
            text="비공개 자료",
            volume="999권",
            sources=["D"],  # chatbot 은 A, B 만 허용
        )
    )
    app = _make_app(service, _runtime_with_sources("A", "B"))
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/d-secret?chatbot_id=cb-public")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_get_chunk_404_when_chatbot_missing() -> None:
    """chatbot_id 미존재 시 404 (qdrant 호출 전에 차단)."""
    service = AsyncMock()
    service.get_chunk_detail = AsyncMock(return_value=None)
    app = _make_app(service, None)  # chatbot 미존재
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/x?chatbot_id=missing")
    assert resp.status_code == 404
    # qdrant 호출은 발생하지 않아야 함 (chatbot 검증이 먼저)
    service.get_chunk_detail.assert_not_awaited()


@pytest.mark.asyncio
async def test_get_chunk_404_when_chunk_missing() -> None:
    service = AsyncMock()
    service.get_chunk_detail = AsyncMock(return_value=None)
    app = _make_app(service, _runtime_with_sources("A"))
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/missing-id?chatbot_id=cb1")
    assert resp.status_code == 404


@pytest.mark.asyncio
async def test_get_chunk_400_when_chatbot_id_missing() -> None:
    """chatbot_id 쿼리 파라미터 미지정 시 422 (FastAPI 자동 검증)."""
    service = AsyncMock()
    app = _make_app(service, _runtime_with_sources("A"))
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/abc-123")
    assert resp.status_code == 422


@pytest.mark.asyncio
async def test_get_chunk_403_when_volume_has_no_full_text_right() -> None:
    """원문 공개 권리가 없는(철회·미등록) 권의 청크는 챗봇 범위 안이어도 내주지 않는다."""
    service = AsyncMock()
    service.get_chunk_detail = AsyncMock(
        return_value=SourceChunkDetail.model_validate(
            {"chunk_id": "abc-123", "text": "본문", "volume": "3권", "sources": ["A"]}
        )
    )
    app = _make_app(service, _runtime_with_sources("A"), full_text_volumes=frozenset({"347권"}))
    transport = ASGITransport(app=app)
    async with AsyncClient(transport=transport, base_url="http://test") as client:
        resp = await client.get("/api/sources/chunks/abc-123?chatbot_id=cb1")
    assert resp.status_code == 403


@pytest.mark.asyncio
async def test_full_text_volumes_reads_only_allowed_full_text_rights() -> None:
    """권리 표 질의 — allowed + scope_full_text 인 권만 원문 공개 대상이다."""
    from sqlalchemy.ext.asyncio import create_async_engine
    from sqlalchemy.pool import StaticPool
    from sqlmodel import SQLModel

    from app.modules.hoondok.models import ContentRight

    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[SQLModel.metadata.tables["content_rights"]])
    async with AsyncSession(engine) as session:
        session.add_all(
            [
                ContentRight(volume="공개권", status="allowed", scope_full_text=True, work_title="a"),
                ContentRight(volume="검색만", status="allowed", scope_full_text=False, work_title="b"),
                ContentRight(volume="철회권", status="revoked", scope_full_text=True, work_title="c"),
            ]
        )
        await session.commit()
        assert await get_full_text_volumes(session) == {"공개권"}
    await engine.dispose()
