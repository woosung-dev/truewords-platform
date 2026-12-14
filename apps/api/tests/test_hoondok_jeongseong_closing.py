"""정성 맺기 (API-HD-095) — 저장·목록 · 다시 맺기 덮어쓰기 · 예전 기기 기록 올리기(서버 우선·날짜 범위) ·
본인 기간만 · 시작 전 409 · 검증 · 인증·CSRF · no-store · GET 정성의 closed_on · 계정 삭제."""

import uuid
from datetime import date, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select

from app.main import app
from app.modules.hoondok.dependencies import get_jeongseong_service
from app.modules.hoondok.models import ClientErrorEvent, JeongseongPeriod, JeongseongReading, MissionLog
from app.modules.hoondok.practice.repository import JeongseongRepository, MissionLogRepository
from app.modules.hoondok.practice.service import JeongseongService
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
TODAY = date(2026, 12, 15)
LIST = "/hoondok/me/jeongseong/closings"
CARD = uuid.UUID(int=7)


def url(period_id: uuid.UUID) -> str:
    return f"/hoondok/me/jeongseong/{period_id}/closing"


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    def as_user(self, user: User | None) -> TestClient:
        self.viewer = user
        return self.client

    async def user(self, name: str = "나") -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name=name)
        self.session.add(user)
        await self.session.commit()
        return user

    async def period(
        self, user: User, *, started_on: date = TODAY - timedelta(days=6), status: str = "completed", topic: str = "감사"
    ) -> JeongseongPeriod:
        period = JeongseongPeriod(
            user_id=user.id, topic=topic, duration_days=7, started_on=started_on, status=status
        )
        self.session.add(period)
        await self.session.commit()
        return period

    def put(self, user: User | None, period_id: uuid.UUID, **body):
        payload = {"card_id": str(CARD), "note": "조급하던 마음이 풀렸어요", "way": "keep", **body}
        return self.as_user(user).put(url(period_id), headers=XHR, json=payload)

    async def rows(self) -> list[JeongseongPeriod]:
        self.session.expire_all()
        return list((await self.session.execute(select(JeongseongPeriod))).scalars().all())


@pytest.fixture
async def ctx():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    tables = [User, UserIdentity, MissionLog, JeongseongPeriod, JeongseongReading, ClientErrorEvent]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_jeongseong_service] = lambda: JeongseongService(
        JeongseongRepository(session), MissionLogRepository(session), today_fn=lambda: TODAY
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_jeongseong_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_close_then_list_and_reclose_overwrites(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me)
    assert ctx.as_user(me).get(LIST).json() == {"items": []}

    res = ctx.put(me, period.id, note="  조급하던 마음이 풀렸어요  ")
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    body = res.json()
    assert body["kept_existing"] is False
    assert body["closing"] == {
        "period_id": str(period.id),
        "topic": "감사",
        "duration_days": 7,
        "started_on": str(TODAY - timedelta(days=6)),
        "closed_on": str(TODAY),
        "card_id": str(CARD),
        "note": "조급하던 마음이 풀렸어요",
        "way": "keep",
    }

    # 같은 기간을 다시 맺으면 바꾼다(웹 addClosing 과 같다). 책갈피를 고르지 않아도 되고 한 줄은 비워도 된다
    res = ctx.put(me, period.id, card_id=None, note="", way="share")
    assert res.status_code == 200
    listed = ctx.as_user(me).get(LIST)
    assert listed.headers["cache-control"] == "private, no-store"
    items = listed.json()["items"]
    assert len(items) == 1 and items[0]["card_id"] is None and items[0]["note"] == "" and items[0]["way"] == "share"
    [row] = await ctx.rows()
    assert row.closing_note is None and row.closed_on == TODAY


@pytest.mark.asyncio
async def test_list_is_recent_first_and_only_mine(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user("다른 사람")
    old = await ctx.period(me, started_on=TODAY - timedelta(days=30), topic="인내")
    new = await ctx.period(me, topic="감사")
    theirs = await ctx.period(other)
    assert ctx.put(me, old.id, source="device", closed_on=str(TODAY - timedelta(days=20))).status_code == 200
    assert ctx.put(me, new.id).status_code == 200
    assert ctx.put(other, theirs.id).status_code == 200
    items = ctx.as_user(me).get(LIST).json()["items"]
    assert [i["topic"] for i in items] == ["감사", "인내"]


@pytest.mark.asyncio
async def test_list_limit_30(ctx: Ctx):
    me = await ctx.user()
    for i in range(32):
        p = JeongseongPeriod(
            user_id=me.id,
            topic=f"주제{i}",
            duration_days=7,
            started_on=TODAY - timedelta(days=100),
            status="completed",
            closed_on=TODAY - timedelta(days=i),
            closing_way="keep",
        )
        ctx.session.add(p)
    await ctx.session.commit()
    items = ctx.as_user(me).get(LIST).json()["items"]
    assert len(items) == 30 and items[0]["topic"] == "주제0" and items[-1]["topic"] == "주제29"


@pytest.mark.asyncio
async def test_device_import_keeps_server_and_checks_date(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me)
    started = TODAY - timedelta(days=6)
    # 기기 기록은 맺은 날을 그대로 올린다
    res = ctx.put(me, period.id, source="device", closed_on=str(started + timedelta(days=6)), note="기기 한 줄")
    assert res.status_code == 200 and res.json()["closing"]["closed_on"] == str(TODAY)
    # 이미 맺은 기간이면 서버 기록 그대로(kept_existing)
    res = ctx.put(me, period.id, source="device", closed_on=str(started), note="또 다른 기기", way="share")
    assert res.status_code == 200
    assert res.json()["kept_existing"] is True and res.json()["closing"]["note"] == "기기 한 줄"

    other = await ctx.period(me, started_on=TODAY - timedelta(days=40))
    for bad in (None, str(TODAY - timedelta(days=41)), str(TODAY + timedelta(days=1))):
        assert ctx.put(me, other.id, source="device", closed_on=bad).status_code == 422
    # source=user 는 보낸 날짜를 무시하고 오늘로 맺는다
    res = ctx.put(me, other.id, closed_on=str(TODAY - timedelta(days=39)))
    assert res.json()["closing"]["closed_on"] == str(TODAY)


@pytest.mark.asyncio
async def test_not_mine_404_upcoming_409(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user("다른 사람")
    theirs = await ctx.period(other)
    assert ctx.put(me, theirs.id).status_code == 404
    assert ctx.put(me, uuid.uuid4()).status_code == 404
    upcoming = await ctx.period(me, started_on=TODAY + timedelta(days=1), status="active")
    res = ctx.put(me, upcoming.id)
    assert res.status_code == 409 and res.json() == {"detail": "시작하지 않은 정성은 맺을 수 없어요"}
    rows = await ctx.rows()
    assert all(r.closed_on is None for r in rows)


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"note": "가" * 41},
        {"way": "throw"},
        {"way": None},
        {"card_id": "not-a-uuid"},
        {"source": "guest"},
    ],
)
async def test_validation_422(ctx: Ctx, body: dict):
    me = await ctx.user()
    period = await ctx.period(me)
    assert ctx.put(me, period.id, **body).status_code == 422


@pytest.mark.asyncio
async def test_note_counts_after_trim(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me)
    assert ctx.put(me, period.id, note=f"  {'가' * 40}  ").status_code == 200


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me)
    assert ctx.as_user(None).get(LIST).status_code == 401
    assert ctx.put(None, period.id).status_code == 401
    body = {"card_id": None, "note": "", "way": "keep"}
    assert ctx.as_user(me).put(url(period.id), json=body).status_code == 403
    assert all(r.closed_on is None for r in await ctx.rows())


@pytest.mark.asyncio
async def test_current_period_and_last_ended_carry_closed_on(ctx: Ctx):
    me = await ctx.user()
    # 마지막 날 맺기 — 진행 중인 기간의 closed_on
    active = await ctx.period(me, started_on=TODAY - timedelta(days=6), status="active")
    assert ctx.as_user(me).get("/hoondok/me/jeongseong").json()["period"]["closed_on"] is None
    ctx.put(me, active.id)
    assert ctx.as_user(me).get("/hoondok/me/jeongseong").json()["period"]["closed_on"] == str(TODAY)


@pytest.mark.asyncio
async def test_last_ended_closed_on(ctx: Ctx):
    me = await ctx.user()
    ended = await ctx.period(me, started_on=TODAY - timedelta(days=8), status="active")
    body = ctx.as_user(me).get("/hoondok/me/jeongseong").json()  # 끝난 active 를 completed 로 정리
    assert body["period"] is None and body["last_ended"]["closed_on"] is None
    ctx.put(me, ended.id)
    assert ctx.as_user(me).get("/hoondok/me/jeongseong").json()["last_ended"]["closed_on"] == str(TODAY)


@pytest.mark.asyncio
async def test_account_delete_removes_closings_with_periods(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user("다른 사람")
    other_id = other.id
    ctx.put(me, (await ctx.period(me)).id)
    ctx.put(other, (await ctx.period(other)).id)
    await IdentityService(UserRepository(ctx.session)).delete_account(
        me, purgers=[JeongseongRepository(ctx.session)]
    )
    assert [r.user_id for r in await ctx.rows()] == [other_id]
