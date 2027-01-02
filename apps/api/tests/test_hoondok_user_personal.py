"""맞춤 첫 말씀 답 (API-HD-126~128) — 저장·바꾸기 · 모두 비우면 지움 · 기기 값 올리기(계정 값 우선) · 검증(모르는 키·개수) ·
깨진 저장값 · 지우기 · 인증·CSRF · no-store · 본인 것만 · 계정 삭제."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.dependencies import get_user_personal_service
from app.modules.hoondok.personal.personal_repository import UserPersonalRepository
from app.modules.hoondok.personal.personal_service import UserPersonalService
from app.modules.hoondok.personal_models import UserPersonalRow
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/personal"
EMPTY = {"interests": [], "moods": [], "reading_time": None, "reading_length": None, "updated_at": None}
ANSWERS = {"interests": ["family", "prayer"], "moods": ["tired"], "reading_time": "dawn", "reading_length": "short"}


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    def as_user(self, user: User | None) -> TestClient:
        self.viewer = user
        return self.client

    async def user(self) -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name="나")
        self.session.add(user)
        await self.session.commit()
        return user

    def put(self, user: User | None, body: dict):
        return self.as_user(user).put(URL, headers=XHR, json=body)

    async def rows(self) -> list[UserPersonalRow]:
        # expire_all 을 쓰지 않는다 — 다음 요청이 쓰는 User 객체까지 만료돼 비동기 밖에서 다시 읽게 된다
        q = select(UserPersonalRow).execution_options(populate_existing=True)
        return list((await self.session.execute(q)).scalars().all())


def _answers(body: dict) -> dict:
    return {k: v for k, v in body.items() if k != "updated_at"}


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, UserIdentity, UserPersonalRow]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_user_personal_service] = lambda: UserPersonalService(UserPersonalRepository(session))
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_user_personal_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_empty_then_save_and_replace(ctx: Ctx):
    me = await ctx.user()
    res = ctx.as_user(me).get(URL)
    assert res.status_code == 200
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json() == EMPTY
    res = ctx.put(me, ANSWERS)
    assert res.status_code == 200 and res.headers["cache-control"] == "private, no-store"
    assert _answers(res.json()) == ANSWERS and res.json()["updated_at"] is not None
    # 답 전체를 바꾼다 — 빠진 칸은 비운다. 같은 키가 두 번 오면 한 번만 둔다
    body = ctx.put(me, {"interests": ["peace", "peace"], "moods": ["joy", "worry"]}).json()
    assert _answers(body) == {
        "interests": ["peace"],
        "moods": ["joy", "worry"],
        "reading_time": None,
        "reading_length": None,
    }
    assert _answers(ctx.as_user(me).get(URL).json()) == _answers(body)


@pytest.mark.asyncio
async def test_all_empty_put_deletes_row(ctx: Ctx):
    me = await ctx.user()
    ctx.put(me, ANSWERS)
    assert ctx.put(me, {}).json() == EMPTY
    assert await ctx.rows() == []
    # 빈 계정이라 다음 기기 값 올리기가 들어간다
    assert ctx.put(me, {**ANSWERS, "source": "device"}).json()["interests"] == ["family", "prayer"]


@pytest.mark.asyncio
async def test_device_upload_account_wins(ctx: Ctx):
    me = await ctx.user()
    # 계정이 비었으면 기기 값을 넣는다
    assert _answers(ctx.put(me, {**ANSWERS, "source": "device"}).json()) == ANSWERS
    # 계정에 답이 있으면 기기 값은 버리고 계정 값을 돌려준다
    body = ctx.put(me, {"interests": ["nation"], "moods": ["joy"], "source": "device"}).json()
    assert _answers(body) == ANSWERS
    # 사용자가 고른 값은 바꾼다
    assert ctx.put(me, {"interests": ["nation"]}).json()["interests"] == ["nation"]


@pytest.mark.asyncio
async def test_delete_and_idempotent(ctx: Ctx):
    me = await ctx.user()
    ctx.put(me, ANSWERS)
    res = ctx.as_user(me).delete(URL, headers=XHR)
    assert res.status_code == 204 and res.headers["cache-control"] == "private, no-store"
    assert await ctx.rows() == []
    assert ctx.as_user(me).get(URL).json() == EMPTY
    assert ctx.as_user(me).delete(URL, headers=XHR).status_code == 204


@pytest.mark.asyncio
async def test_broken_stored_value_is_dropped_on_read(ctx: Ctx):
    me = await ctx.user()
    ctx.session.add(UserPersonalRow(user_id=me.id, interests=["family", "x", "family", 3], moods="bad"))  # pyright: ignore[reportArgumentType]
    await ctx.session.commit()
    body = ctx.as_user(me).get(URL).json()
    assert body["interests"] == ["family"] and body["moods"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"interests": ["unknown"]},
        {"moods": ["tired", "joy", "worry"]},  # 마음은 둘까지
        {"moods": ["happy"]},
        {"reading_time": "evening"},
        {"reading_length": "medium"},
        {"interests": ["family"], "note": "자유 글"},  # 모르는 키
        {"interests": "family"},
        {"source": "admin"},
        {"interests": ["family"] * 23},
    ],
)
async def test_validation_422(ctx: Ctx, body: dict):
    me = await ctx.user()
    assert ctx.put(me, body).status_code == 422
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    assert ctx.as_user(None).get(URL).status_code == 401
    assert ctx.put(None, ANSWERS).status_code == 401
    assert ctx.as_user(None).delete(URL, headers=XHR).status_code == 401
    # CSRF 헤더 없는 쓰기는 거절
    assert ctx.as_user(me).put(URL, json=ANSWERS).status_code == 403
    assert ctx.as_user(me).delete(URL).status_code == 403
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_only_own_answers(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.put(other, ANSWERS)
    assert ctx.as_user(me).get(URL).json() == EMPTY
    ctx.put(me, {"interests": ["nation"]})
    ctx.as_user(me).delete(URL, headers=XHR)
    assert _answers(ctx.as_user(other).get(URL).json()) == ANSWERS


@pytest.mark.asyncio
async def test_account_delete_purges_only_own(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    other_id = other.id
    ctx.put(me, ANSWERS)
    ctx.put(other, ANSWERS)
    await IdentityService(UserRepository(ctx.session)).delete_account(me, purgers=[UserPersonalRepository(ctx.session)])
    assert [r.user_id for r in await ctx.rows()] == [other_id]
