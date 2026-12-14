"""읽음 표시 (API-HD-096) — 합치기(웹 addRange 규칙) · 권 40개·범위 400개 상한 · 검증 · 인증·CSRF · no-store · 계정 삭제."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select

from app.main import app
from app.modules.hoondok.read_range_models import ReadRangeRow
from app.modules.hoondok.read_ranges.repository import ReadRangeRepository
from app.modules.hoondok.read_ranges.router import get_read_range_service
from app.modules.hoondok.read_ranges.schemas import merge_ranges
from app.modules.hoondok.read_ranges.service import ReadRangeService
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/read-ranges"
VOLUME = "천성경/1권"


def test_merge_matches_web_add_range():
    # 겹치거나 맞닿으면 합치고, 떨어져 있으면 따로 둔다(웹 read-ranges.ts addRange 와 같다)
    assert merge_ranges([[0, 4]], [[5, 9]]) == [[0, 9]]
    assert merge_ranges([[0, 4]], [[6, 9]]) == [[0, 4], [6, 9]]
    assert merge_ranges([[10, 20]], [[0, 3], [2, 12]]) == [[0, 20]]
    assert merge_ranges([], [[3, 3], [3, 3]]) == [[3, 3]]
    # 권마다 마지막 400개만
    many = [[i * 3, i * 3] for i in range(450)]
    merged = merge_ranges([], many)
    assert len(merged) == 400 and merged[0] == [150, 150]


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

    def post(self, user: User | None, items: list[dict]):
        return self.as_user(user).post(URL, headers=XHR, json={"items": items})

    def get(self, user: User | None, volume: str = VOLUME):
        return self.as_user(user).get(URL, params={"volume": volume})

    async def rows(self) -> list[ReadRangeRow]:
        self.session.expire_all()
        return list((await self.session.execute(select(ReadRangeRow))).scalars().all())


@pytest.fixture
async def ctx():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    tables = [User, UserIdentity, ReadRangeRow]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_read_range_service] = lambda: ReadRangeService(ReadRangeRepository(session))
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_read_range_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_add_merges_and_get(ctx: Ctx):
    me = await ctx.user()
    res = ctx.get(me)
    assert res.json() == {"volume": VOLUME, "ranges": []}
    assert res.headers["cache-control"] == "private, no-store"

    res = ctx.post(me, [{"volume": VOLUME, "ranges": [[0, 4]]}])
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json() == {"items": [{"volume": VOLUME, "ranges": [[0, 4]]}]}
    res = ctx.post(me, [{"volume": VOLUME, "ranges": [[5, 9], [20, 22]]}, {"volume": "다른 권", "ranges": [[1, 1]]}])
    assert res.json()["items"] == [
        {"volume": VOLUME, "ranges": [[0, 9], [20, 22]]},
        {"volume": "다른 권", "ranges": [[1, 1]]},
    ]
    assert ctx.get(me).json()["ranges"] == [[0, 9], [20, 22]]
    # 같은 범위를 다시 보내도 결과가 같다
    ctx.post(me, [{"volume": VOLUME, "ranges": [[0, 9]]}])
    assert ctx.get(me).json()["ranges"] == [[0, 9], [20, 22]]
    assert len(await ctx.rows()) == 2


@pytest.mark.asyncio
async def test_same_volume_twice_in_one_request(ctx: Ctx):
    me = await ctx.user()
    res = ctx.post(me, [{"volume": VOLUME, "ranges": [[0, 1]]}, {"volume": VOLUME, "ranges": [[2, 3]]}])
    assert res.json() == {"items": [{"volume": VOLUME, "ranges": [[0, 3]]}]}
    assert len(await ctx.rows()) == 1


@pytest.mark.asyncio
async def test_keeps_40_recent_volumes(ctx: Ctx):
    me = await ctx.user()
    # 예전 기기 기록 올리기 — 앞쪽이 최근이다
    items = [{"volume": f"권{i:02d}", "ranges": [[0, 0]]} for i in range(40)]
    assert ctx.post(me, items).status_code == 200
    assert ctx.post(me, [{"volume": "새 권", "ranges": [[0, 0]]}]).status_code == 200
    volumes = {r.volume for r in await ctx.rows()}
    assert len(volumes) == 40 and "새 권" in volumes and "권39" not in volumes and "권00" in volumes


@pytest.mark.asyncio
async def test_only_own_rows(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.post(other, [{"volume": VOLUME, "ranges": [[0, 9]]}])
    assert ctx.get(me).json()["ranges"] == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "items",
    [
        [],
        [{"volume": "", "ranges": [[0, 1]]}],
        [{"volume": "가" * 513, "ranges": [[0, 1]]}],
        [{"volume": VOLUME, "ranges": []}],
        [{"volume": VOLUME, "ranges": [[5, 1]]}],
        [{"volume": VOLUME, "ranges": [[-1, 1]]}],
        [{"volume": VOLUME, "ranges": [[0, 1, 2]]}],
        [{"volume": VOLUME, "ranges": [["0", 1]]}],
        [{"volume": VOLUME, "ranges": [[0, 1_000_001]]}],
        [{"volume": VOLUME, "ranges": [[i, i] for i in range(401)]}],
        [{"volume": f"권{i}", "ranges": [[0, 0]]} for i in range(41)],
    ],
)
async def test_validation_422(ctx: Ctx, items: list):
    me = await ctx.user()
    assert ctx.post(me, items).status_code == 422
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    assert ctx.get(None).status_code == 401
    assert ctx.post(None, [{"volume": VOLUME, "ranges": [[0, 1]]}]).status_code == 401
    res = ctx.as_user(me).post(URL, json={"items": [{"volume": VOLUME, "ranges": [[0, 1]]}]})
    assert res.status_code == 403
    assert ctx.as_user(me).get(URL).status_code == 422  # volume 필수
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_account_delete_purges_only_own(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    other_id = other.id
    ctx.post(me, [{"volume": VOLUME, "ranges": [[0, 1]]}])
    ctx.post(other, [{"volume": VOLUME, "ranges": [[0, 1]]}])
    await IdentityService(UserRepository(ctx.session)).delete_account(me, purgers=[ReadRangeRepository(ctx.session)])
    assert [r.user_id for r in await ctx.rows()] == [other_id]
