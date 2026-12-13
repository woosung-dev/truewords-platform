"""책갈피 개인화 API-HD-093 — 조회(행 없음 = 빈 값) · 전체 교체 · 401 · CSRF · 422 · 계정 삭제 purge."""

from __future__ import annotations

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel

from app.main import app
from app.modules.hoondok.dependencies import get_personalization_repository
from app.modules.hoondok.personal.personalization_repository import PersonalizationRepository
from app.modules.hoondok.personalization_models import HoondokPersonalization
from app.modules.identity.dependencies import COOKIE_NAME, get_identity_repository
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/personalization"


async def _engine_session():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[User.__table__, UserIdentity.__table__, HoondokPersonalization.__table__],  # pyright: ignore[reportAttributeAccessIssue]
        )
    return engine, AsyncSession(engine, expire_on_commit=False)


# --- repository (aiosqlite) ---------------------------------------------------


@pytest.mark.asyncio
async def test_repo_delete_for_user_only_removes_own_row():
    engine, session = await _engine_session()
    try:
        repo = PersonalizationRepository(session)
        mine, other = uuid.uuid4(), uuid.uuid4()
        for user_id in (mine, other):
            await repo.save(HoondokPersonalization(user_id=user_id, interests=["family"], moods=["tired"]))

        await repo.delete_for_user(mine)
        await session.commit()

        assert await repo.get(mine) is None
        kept = await repo.get(other)
        assert kept is not None and kept.interests == ["family"] and kept.moods == ["tired"]
    finally:
        await session.close()
        await engine.dispose()


# --- router -------------------------------------------------------------------


@pytest.fixture
async def client():
    engine, session = await _engine_session()
    me = User(email="me@example.com", password_hash="x", display_name="효진")
    other = User(email="other@example.com", password_hash="x", display_name="지훈")
    session.add_all([me, other])
    await session.commit()

    class _Users:
        async def get_by_id(self, user_id):
            return await session.get(User, user_id)

    app.dependency_overrides[get_identity_repository] = lambda: _Users()
    app.dependency_overrides[get_personalization_repository] = lambda: PersonalizationRepository(session)
    try:
        c = TestClient(app)
        c.me, c.other, c.session = me, other, session  # type: ignore[attr-defined]
        yield c
    finally:
        app.dependency_overrides.pop(get_identity_repository, None)
        app.dependency_overrides.pop(get_personalization_repository, None)
        await session.close()
        await engine.dispose()


def _login(client: TestClient, user: User) -> None:
    client.cookies.set(COOKIE_NAME, IdentityService.issue_token(user))


def test_requires_login(client: TestClient):
    assert client.get(URL).status_code == 401
    assert client.put(URL, json={"interests": [], "moods": []}, headers=XHR).status_code == 401


def test_get_without_row_returns_empty_and_null_updated_at(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.get(URL)
    assert res.status_code == 200
    assert res.json() == {"interests": [], "moods": [], "updated_at": None}


def test_put_replaces_whole_value_and_is_per_account(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    first = client.put(URL, json={"interests": ["family", "prayer"], "moods": ["thankful", "tired"]}, headers=XHR)
    assert first.status_code == 200
    body = first.json()
    assert body["interests"] == ["family", "prayer"] and body["moods"] == ["thankful", "tired"]
    assert body["updated_at"] is not None

    # 전체 교체 — 빠진 값은 지워진다. 빈 배열도 "고른 적 있음"(updated_at 있음)으로 남는다
    second = client.put(URL, json={"interests": [], "moods": []}, headers=XHR)
    assert second.status_code == 200 and second.json()["interests"] == [] and second.json()["moods"] == []
    assert client.get(URL).json()["updated_at"] is not None

    # 다른 계정은 영향이 없다
    _login(client, client.other)  # type: ignore[attr-defined]
    assert client.get(URL).json() == {"interests": [], "moods": [], "updated_at": None}


def test_put_dedupes_ids_keeping_order(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.put(URL, json={"interests": ["peace", "family", "peace"], "moods": ["joy", "joy"]}, headers=XHR)
    assert res.status_code == 200
    assert res.json()["interests"] == ["peace", "family"] and res.json()["moods"] == ["joy"]


def test_put_without_csrf_header_is_403(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.put(URL, json={"interests": ["family"], "moods": []})
    assert res.status_code == 403
    assert client.get(URL).json()["updated_at"] is None


@pytest.mark.parametrize(
    "payload",
    [
        {"interests": ["unknown"], "moods": []},
        {"interests": [], "moods": ["hard"]},  # 없앤 위기 선택지
        {"interests": [], "moods": ["tired", "thankful", "joy"]},
        {"interests": [], "moods": [], "readingTime": "dawn"},  # 모르는 필드(extra=forbid)
        {"interests": "family", "moods": []},
    ],
)
def test_put_rejects_invalid_payload_with_422(client: TestClient, payload: dict):
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.put(URL, json=payload, headers=XHR).status_code == 422
    assert client.get(URL).json()["updated_at"] is None


@pytest.mark.asyncio
async def test_get_drops_ids_no_longer_offered(client: TestClient):
    """선택지를 줄인 뒤 남은 옛 id 는 응답에서 빠진다(응답 검증 500 방지)."""
    session: AsyncSession = client.session  # type: ignore[attr-defined]
    session.add(HoondokPersonalization(user_id=client.me.id, interests=["family", "old"], moods=["hard", "joy"]))  # type: ignore[attr-defined]
    await session.commit()
    _login(client, client.me)  # type: ignore[attr-defined]
    body = client.get(URL).json()
    assert body["interests"] == ["family"] and body["moods"] == ["joy"]
