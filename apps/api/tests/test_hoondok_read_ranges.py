"""읽음 표시 (API-HD-118·119) — 로그인·CSRF · 합치기 규칙(웹 addRange 와 같음) · 한 요청 안 같은 권 · 40권 상한 ·
형식 거절 · 남의 범위 조회 불가 · 계정 삭제."""

import uuid

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.dependencies import get_read_range_service
from app.modules.hoondok.read_range_models import ReadRangeRow
from app.modules.hoondok.read_ranges.read_ranges_repository import ReadRangeRepository
from app.modules.hoondok.read_ranges.read_ranges_schemas import RANGE_MAX, VOLUME_MAX, merge_ranges
from app.modules.hoondok.read_ranges.read_ranges_service import ReadRangeService
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity

URL = "/hoondok/me/read-ranges"
XHR = {"X-Requested-With": "XMLHttpRequest"}
VOL = "천성경/제1편"


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    async def user(self) -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name="나")
        self.session.add(user)
        await self.session.commit()
        return user

    def add(self, user: User | None, items: list[dict], headers: dict | None = XHR):
        self.viewer = user
        return self.client.post(URL, json={"items": items}, headers=headers or {})

    def get(self, user: User | None, volume: str | None = VOL):
        self.viewer = user
        return self.client.get(URL, params={} if volume is None else {"volume": volume})


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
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


def test_merge_joins_overlapping_and_adjacent_ranges():
    assert merge_ranges([[0, 4], [10, 12]], [[5, 6], [11, 20], [30, 30]]) == [[0, 6], [10, 20], [30, 30]]
    assert merge_ranges([], [[3, 5], [0, 1]]) == [[0, 1], [3, 5]]  # 2 는 안 읽었으니 떨어진 채로 둔다
    assert merge_ranges([[0, 10]], [[2, 3]]) == [[0, 10]]  # 안에 든 범위는 그대로 흡수


def test_merge_keeps_last_ranges_only():
    many = [[i * 2, i * 2] for i in range(RANGE_MAX + 5)]
    merged = merge_ranges([], many)
    assert len(merged) == RANGE_MAX and merged[-1] == many[-1]


@pytest.mark.asyncio
async def test_login_and_csrf_required(ctx: Ctx):
    me = await ctx.user()
    assert ctx.get(None).status_code == 401
    assert ctx.add(None, [{"volume": VOL, "ranges": [[0, 1]]}]).status_code == 401
    assert ctx.add(me, [{"volume": VOL, "ranges": [[0, 1]]}], headers=None).status_code == 403
    assert ctx.get(me, volume=None).status_code == 422


@pytest.mark.asyncio
async def test_add_merges_with_saved_ranges_and_get_returns_them(ctx: Ctx):
    me = await ctx.user()
    assert ctx.get(me).json() == {"volume": VOL, "ranges": []}
    first = ctx.add(me, [{"volume": VOL, "ranges": [[0, 4]]}])
    assert first.status_code == 200
    assert first.headers["cache-control"] == "private, no-store"
    second = ctx.add(me, [{"volume": VOL, "ranges": [[5, 9], [20, 22]]}]).json()
    assert second == {"items": [{"volume": VOL, "ranges": [[0, 9], [20, 22]]}]}
    got = ctx.get(me)
    assert got.json() == {"volume": VOL, "ranges": [[0, 9], [20, 22]]}
    assert got.headers["cache-control"] == "private, no-store"


@pytest.mark.asyncio
async def test_same_volume_twice_in_one_request_is_one_row(ctx: Ctx):
    me = await ctx.user()
    body = ctx.add(me, [{"volume": VOL, "ranges": [[0, 1]]}, {"volume": VOL, "ranges": [[2, 3]]}]).json()
    assert body == {"items": [{"volume": VOL, "ranges": [[0, 3]]}]}
    rows = (await ctx.session.execute(select(ReadRangeRow))).scalars().all()
    assert len(rows) == 1


@pytest.mark.asyncio
async def test_keeps_recent_volumes_only(ctx: Ctx):
    me = await ctx.user()
    # items 앞쪽이 최근 — 넘친 만큼 뒤쪽(오래된) 권이 빠진다
    items = [{"volume": f"권{i}", "ranges": [[0, 0]]} for i in range(VOLUME_MAX)]
    assert ctx.add(me, items).status_code == 200
    assert ctx.add(me, [{"volume": "새 권", "ranges": [[0, 0]]}]).status_code == 200
    volumes = {r.volume for r in (await ctx.session.execute(select(ReadRangeRow))).scalars().all()}
    assert len(volumes) == VOLUME_MAX
    assert "새 권" in volumes and "권0" in volumes and f"권{VOLUME_MAX - 1}" not in volumes


@pytest.mark.asyncio
async def test_other_users_ranges_are_not_visible(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.add(other, [{"volume": VOL, "ranges": [[0, 50]]}])
    assert ctx.get(me).json() == {"volume": VOL, "ranges": []}
    assert ctx.add(me, [{"volume": VOL, "ranges": [[100, 101]]}]).json()["items"][0]["ranges"] == [[100, 101]]
    assert ctx.get(other).json()["ranges"] == [[0, 50]]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "items",
    [
        [],
        [{"volume": "", "ranges": [[0, 1]]}],
        [{"volume": "x" * 513, "ranges": [[0, 1]]}],
        [{"volume": VOL, "ranges": []}],
        [{"volume": VOL, "ranges": [[3, 1]]}],
        [{"volume": VOL, "ranges": [[-1, 1]]}],
        [{"volume": VOL, "ranges": [[0, 1_000_001]]}],
        [{"volume": VOL, "ranges": [[0]]}],
        [{"volume": VOL, "ranges": [[0, 1, 2]]}],
        [{"volume": VOL, "ranges": [["0", 1]]}],
        [{"volume": VOL, "ranges": [[0, 0]] * (RANGE_MAX + 1)}],
        [{"volume": f"권{i}", "ranges": [[0, 0]]} for i in range(VOLUME_MAX + 1)],
    ],
)
async def test_rejects_bad_input(ctx: Ctx, items: list[dict]):
    me = await ctx.user()
    assert ctx.add(me, items).status_code == 422


@pytest.mark.asyncio
async def test_account_delete_purges_only_own_ranges(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.add(me, [{"volume": VOL, "ranges": [[0, 1]]}])
    ctx.add(other, [{"volume": VOL, "ranges": [[0, 1]]}])

    await ReadRangeRepository(ctx.session).delete_for_user(me.id)
    await ctx.session.commit()

    rows = (await ctx.session.execute(select(ReadRangeRow))).scalars().all()
    assert [r.user_id for r in rows] == [other.id]
