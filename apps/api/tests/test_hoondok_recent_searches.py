"""최근 검색 (API-HD-122~125) — 더하기·같은 말 맨 앞·중복 없음·10개 상한·여러 개 순서 · 한 개/모두 지우기 ·
검증 · 인증·CSRF · no-store · 본인 것만 · 검색어가 로그에 남지 않음 · 계정 삭제."""

import logging
import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.dependencies import get_recent_search_service
from app.modules.hoondok.recent_search_models import RecentSearchRow
from app.modules.hoondok.recent_searches.recent_searches_repository import RecentSearchRepository
from app.modules.hoondok.recent_searches.recent_searches_service import RecentSearchService
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/recent-searches"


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

    def add(self, user: User | None, *queries: str):
        return self.as_user(user).post(URL, headers=XHR, json={"queries": list(queries)})

    def queries(self, user: User) -> list[str]:
        return [item["query"] for item in self.as_user(user).get(URL).json()["items"]]

    async def rows(self) -> list[RecentSearchRow]:
        self.session.expire_all()
        return list((await self.session.execute(select(RecentSearchRow))).scalars().all())


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, UserIdentity, RecentSearchRow]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_recent_search_service] = lambda: RecentSearchService(RecentSearchRepository(session))
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_recent_search_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_add_moves_same_query_to_top_without_duplicates(ctx: Ctx):
    me = await ctx.user()
    res = ctx.as_user(me).get(URL)
    assert res.status_code == 200 and res.json() == {"items": []}
    assert res.headers["cache-control"] == "private, no-store"

    res = ctx.add(me, "  참사랑 ")
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert [i["query"] for i in res.json()["items"]] == ["참사랑"]
    ctx.add(me, "축복")
    ctx.add(me, "참사랑")
    assert ctx.queries(me) == ["참사랑", "축복"]
    assert len(await ctx.rows()) == 2


@pytest.mark.asyncio
async def test_batch_keeps_order_and_dedupes(ctx: Ctx):
    me = await ctx.user()
    ctx.add(me, "옛 말")
    assert [i["query"] for i in ctx.add(me, "가", "나", "가", "다").json()["items"]] == ["가", "나", "다", "옛 말"]


@pytest.mark.asyncio
async def test_keeps_latest_10(ctx: Ctx):
    me = await ctx.user()
    ctx.add(me, *[f"q{i}" for i in range(10)])
    for i in range(10, 13):
        ctx.add(me, f"q{i}")
    assert ctx.queries(me) == ["q12", "q11", "q10", "q0", "q1", "q2", "q3", "q4", "q5", "q6"]
    assert len(await ctx.rows()) == 10


@pytest.mark.asyncio
async def test_delete_one_and_all_only_own(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.add(me, "가", "나")
    ctx.add(other, "남의 말")
    first = ctx.as_user(me).get(URL).json()["items"][0]
    other_item = ctx.as_user(other).get(URL).json()["items"][0]
    # 남의 것·없는 id 는 404 — 지우지 않는다
    assert ctx.as_user(me).delete(f"{URL}/{other_item['id']}", headers=XHR).status_code == 404
    assert ctx.as_user(me).delete(f"{URL}/{uuid.uuid4()}", headers=XHR).status_code == 404
    res = ctx.as_user(me).delete(f"{URL}/{first['id']}", headers=XHR)
    assert res.status_code == 204 and res.headers["cache-control"] == "private, no-store"
    assert ctx.queries(me) == ["나"]
    # 모두 지우기는 내 것만
    assert ctx.as_user(me).delete(URL, headers=XHR).status_code == 204
    assert ctx.queries(me) == []
    assert ctx.queries(other) == ["남의 말"]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"queries": []},
        {"queries": ["   "]},
        {"queries": ["가" * 201]},
        {"queries": [f"q{i}" for i in range(11)]},
        {"queries": [1]},
        {"queries": ["가"], "source": "device"},
        {},
    ],
)
async def test_validation_422(ctx: Ctx, body: dict):
    me = await ctx.user()
    assert ctx.as_user(me).post(URL, headers=XHR, json=body).status_code == 422
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    assert ctx.as_user(None).get(URL).status_code == 401
    assert ctx.add(None, "가").status_code == 401
    assert ctx.as_user(None).delete(URL, headers=XHR).status_code == 401
    assert ctx.as_user(me).post(URL, json={"queries": ["가"]}).status_code == 403
    ctx.add(me, "가")
    item = ctx.as_user(me).get(URL).json()["items"][0]
    assert ctx.as_user(me).delete(f"{URL}/{item['id']}").status_code == 403
    assert ctx.as_user(me).delete(URL).status_code == 403
    assert ctx.queries(me) == ["가"]


@pytest.mark.asyncio
async def test_query_not_logged(ctx: Ctx, caplog: pytest.LogCaptureFixture):
    me = await ctx.user()
    sentinel = "검색어센티널7f3a"
    # 운영 로그 수준(INFO). 엔진은 echo=False 라 SQL 바인딩 값을 남기지 않는다(드라이버 DEBUG 로그는 운영에서 꺼져 있다)
    with caplog.at_level(logging.INFO):
        ctx.add(me, sentinel)
        ctx.add(me, sentinel)
        ctx.as_user(me).get(URL)
        item = ctx.as_user(me).get(URL).json()["items"][0]
        ctx.as_user(me).delete(f"{URL}/{item['id']}", headers=XHR)
        ctx.as_user(me).post(URL, headers=XHR, json={"queries": [sentinel * 21]})  # 200자 초과 422
    assert sentinel not in caplog.text


@pytest.mark.asyncio
async def test_account_delete_purges_only_own(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    other_id = other.id
    ctx.add(me, "가")
    ctx.add(other, "나")
    await IdentityService(UserRepository(ctx.session)).delete_account(me, purgers=[RecentSearchRepository(ctx.session)])
    assert [r.user_id for r in await ctx.rows()] == [other_id]
