"""훈독 나눔 (API-HD-087~090, DEC-PWA-031) — 선택 공유 · 마친 사람만 열람 · 익명 · 오늘 편성분 · 숨김 · 계정 삭제."""

import uuid
from datetime import UTC, date, datetime
from unittest.mock import AsyncMock, MagicMock

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.dialects import postgresql
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.ai_daily_models import AiDailySchedule
from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.share.share_repository import MeditationShareRepository
from app.modules.hoondok.share.share_router import get_share_service
from app.modules.hoondok.share.share_service import MeditationShareService
from app.modules.hoondok.share_models import MeditationShare
from app.modules.identity.dependencies import get_current_user, get_optional_user
from app.modules.identity.models import User

XHR = {"X-Requested-With": "XMLHttpRequest"}
TODAY = date(2026, 12, 12)
CONTENT = uuid.UUID(int=77)


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    def as_user(self, user: User | None) -> Ctx:
        self.viewer = user
        return self

    async def user(self, name: str, *, meditated: bool = True, deleted: bool = False) -> User:
        user = User(
            email=f"{uuid.uuid4().hex}@example.com",
            password_hash="x",
            display_name=name,
            deleted_at=datetime(2026, 12, 1, tzinfo=UTC) if deleted else None,
        )
        self.session.add(user)
        await self.session.commit()
        if meditated:
            self.session.add(MissionLog(user_id=user.id, mission_date=TODAY, kind="meditate"))
            await self.session.commit()
        return user

    def share(self, user: User, **body):
        self.as_user(user)
        payload = {"content_id": str(CONTENT), "marked": ["사랑은 주는 것이다."], "find_text": "주는 사랑", **body}
        return self.client.put("/hoondok/me/meditate/share", headers=XHR, json=payload)


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, MissionLog, AiDailySchedule, MeditationShare, AdminAuditLog]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(AiDailySchedule(day=TODAY, content_id=CONTENT))
    await session.commit()
    c = Ctx(TestClient(app), session)

    def current() -> User:
        if c.viewer is None:
            from fastapi import HTTPException

            raise HTTPException(status_code=401)
        return c.viewer

    app.dependency_overrides[get_share_service] = lambda: MeditationShareService(
        MeditationShareRepository(session), today_fn=lambda: TODAY
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    app.dependency_overrides[get_current_user] = current
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4(), "email": settings.demo_admin_email}
    try:
        yield c
    finally:
        for p in (get_share_service, get_optional_user, get_current_user, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_nothing_shared_by_default_and_locked_until_meditated(ctx: Ctx):
    a = await ctx.user("김식구")
    walker = await ctx.user("아직", meditated=False)
    assert ctx.share(a).status_code == 200

    feed = ctx.as_user(walker).client.get("/hoondok/meditate/shares").json()
    assert (feed["is_unlocked"], feed["count"], feed["items"]) == (False, 1, [])
    guest = ctx.as_user(None).client.get("/hoondok/meditate/shares").json()
    assert (guest["is_unlocked"], guest["items"]) == (False, [])

    # 마치지 않은 사람은 나눌 수도 없다
    assert ctx.share(walker).status_code == 409


@pytest.mark.asyncio
async def test_anonymous_by_default_name_only_when_chosen(ctx: Ctx):
    a, b, me = await ctx.user("김식구"), await ctx.user("이식구"), await ctx.user("나")
    ctx.share(a)
    ctx.share(b, show_name=True, marked=[], find_text="", act_text="전화하기")
    items = ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["items"]
    assert [i["author"] for i in items] == ["이식구", "익명의 식구"]  # 최신순
    assert items[0]["act_text"] == "전화하기" and items[0]["marked"] == []
    assert all(i["is_mine"] is False for i in items)
    assert "user_id" not in items[0] and "email" not in items[0]


@pytest.mark.asyncio
async def test_share_validation_today_only_and_overwrite(ctx: Ctx):
    me = await ctx.user("나")
    assert ctx.share(me, marked=[], find_text="", act_text="").status_code == 422  # 빈 나눔
    assert ctx.share(me, marked=["가" * 201]).status_code == 422
    assert ctx.share(me, content_id=str(uuid.uuid4())).status_code == 409  # 오늘 편성분 아님
    ctx.share(me, find_text="첫 답")
    again = ctx.share(me, find_text="고친 답", show_name=True).json()
    assert again["share"]["find_text"] == "고친 답" and again["show_name"] is True
    rows = (await ctx.session.execute(select(MeditationShare))).scalars().all()
    assert len(rows) == 1
    assert ctx.client.put("/hoondok/me/meditate/share", json={}).status_code == 403  # CSRF 헤더 없음


@pytest.mark.asyncio
async def test_unshare_removes_and_mine_reflects(ctx: Ctx):
    me = await ctx.user("나")
    ctx.share(me)
    assert ctx.as_user(me).client.get("/hoondok/me/meditate/share").json()["share"]["is_mine"] is True
    assert ctx.client.delete("/hoondok/me/meditate/share", headers=XHR).status_code == 204
    assert ctx.client.get("/hoondok/me/meditate/share").json()["share"] is None
    assert ctx.client.get("/hoondok/meditate/shares").json()["count"] == 0


@pytest.mark.asyncio
async def test_admin_hide_keeps_hidden_on_reshare_and_audits(ctx: Ctx):
    a, me = await ctx.user("김식구"), await ctx.user("나")
    share_id = ctx.share(a).json()["share"]["id"]
    admin_list = ctx.client.get("/admin/hoondok/meditate-shares").json()
    assert admin_list["items"][0]["display_name"] == "김식구"  # 익명이어도 관리자는 안다
    res = ctx.client.patch(f"/admin/hoondok/meditate-shares/{share_id}", headers=XHR, json={"status": "hidden"})
    assert res.json()["status"] == "hidden"
    assert ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["count"] == 0
    ctx.share(a, find_text="다시")
    mine = ctx.as_user(a).client.get("/hoondok/me/meditate/share").json()
    assert mine["is_hidden"] is True
    assert ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["items"] == []
    logs = (await ctx.session.execute(select(AdminAuditLog))).scalars().all()
    assert [log.action for log in logs] == ["meditation_share.hide"]
    assert "find_text" not in logs[0].changes


@pytest.mark.asyncio
async def test_unshare_and_reshare_does_not_undo_admin_hide(ctx: Ctx):
    """숨긴 나눔을 내렸다가 다시 올려도 숨김이 풀리지 않는다. 내린 글의 본문은 남기지 않는다."""
    a, me = await ctx.user("김식구"), await ctx.user("나")
    url = f"/admin/hoondok/meditate-shares/{ctx.share(a).json()['share']['id']}"
    ctx.client.patch(url, headers=XHR, json={"status": "hidden"})

    assert ctx.client.delete("/hoondok/me/meditate/share", headers=XHR).status_code == 204
    assert ctx.client.get("/hoondok/me/meditate/share").json()["share"] is None
    row = (await ctx.session.execute(select(MeditationShare))).scalar_one()
    assert (row.marked, row.find_text, row.act_text) == ([], "", "")

    assert ctx.share(a, find_text="다시").json()["is_hidden"] is True
    assert ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["items"] == []

    # 본인이 내린 상태에서 관리자가 숨김을 풀면 빈 카드가 목록에 뜨지 않게 행을 지운다.
    ctx.as_user(a).client.delete("/hoondok/me/meditate/share", headers=XHR)
    assert ctx.client.patch(url, headers=XHR, json={"status": "visible"}).status_code == 200
    assert ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["count"] == 0
    assert (await ctx.session.execute(select(MeditationShare))).scalars().all() == []


@pytest.mark.asyncio
async def test_deleted_user_hidden_and_purged(ctx: Ctx):
    a, me = await ctx.user("김식구"), await ctx.user("나")
    ctx.share(a)
    a.deleted_at = datetime(2026, 12, 12, tzinfo=UTC)
    ctx.session.add(a)
    await ctx.session.commit()
    assert ctx.as_user(me).client.get("/hoondok/meditate/shares").json()["count"] == 0
    await MeditationShareRepository(ctx.session).delete_for_user(a.id)
    await ctx.session.commit()
    assert (await ctx.session.execute(select(MeditationShare))).scalars().all() == []


@pytest.mark.asyncio
async def test_pagination_with_before(ctx: Ctx):
    me = await ctx.user("나")
    for i in range(23):
        u = await ctx.user(f"식구{i}")
        ctx.session.add(
            MeditationShare(
                user_id=u.id,
                content_id=CONTENT,
                open_date=TODAY,
                find_text=f"{i}",
                created_at=datetime(2026, 12, 12, 0, i, tzinfo=UTC),
            )
        )
    await ctx.session.commit()
    first = ctx.as_user(me).client.get("/hoondok/meditate/shares").json()
    assert len(first["items"]) == 20 and first["items"][0]["find_text"] == "22" and first["count"] == 23
    second = ctx.client.get("/hoondok/meditate/shares", params={"before": first["next_before"]}).json()
    assert [i["find_text"] for i in second["items"]] == ["2", "1", "0"] and second["next_before"] is None


@pytest.mark.asyncio
async def test_unshare_and_hide_lock_the_row_before_reading_status():
    """동시에 온 숨김과 내리기가 서로를 덮지 않게 둘 다 잠그고 읽는다(SQLite 는 잠금을 무시해 SQL 로 확인한다)."""
    session = AsyncMock()
    session.execute.return_value = MagicMock()
    repo = MeditationShareRepository(session)
    await repo.get_mine(uuid.uuid4(), date(2026, 12, 22), uuid.uuid4(), lock=True)
    await repo.get_locked(uuid.uuid4())
    for call in session.execute.await_args_list:
        assert "FOR UPDATE" in str(call.args[0].compile(dialect=postgresql.dialect()))
