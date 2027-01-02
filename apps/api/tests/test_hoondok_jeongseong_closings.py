"""정성 맺기 (API-HD-097~099) — 저장·덮어쓰기 · 남의 기간 404 · 맺을 수 없는 기간 · 책갈피·한 줄·맺은 날 검증 · 목록 순서 · 기간 안 책갈피 · 계정 삭제."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.dependencies import get_jeongseong_closing_service
from app.modules.hoondok.models import (
    CardCollection,
    CardCollectionItem,
    CardReceipt,
    ClientErrorEvent,
    ContentRight,
    JeongseongClosing,
    JeongseongPeriod,
    JeongseongReading,
    OfficialJeongseong,
    WordCard,
)
from app.modules.hoondok.practice.repository import JeongseongClosingRepository, JeongseongRepository
from app.modules.hoondok.practice.service import JeongseongClosingService
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow
from app.modules.identity.dependencies import get_optional_user, get_user_data_purgers
from app.modules.identity.models import User, UserIdentity

TODAY = date(2026, 12, 14)
URL = "/hoondok/me/jeongseong/closings"
XHR = {"X-Requested-With": "XMLHttpRequest"}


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

    async def period(self, user: User, started_on: date, days: int = 7, status: str = "completed") -> JeongseongPeriod:
        period = JeongseongPeriod(
            user_id=user.id,
            topic="감사",
            resolution="날마다 한 줄",
            duration_days=days,
            started_on=started_on,
            status=status,
        )
        self.session.add(period)
        await self.session.commit()
        return period

    async def card(
        self, n: int, user: User | None = None, received_on: date | None = None, status: str = "active"
    ) -> uuid.UUID:
        card = WordCard(
            id=uuid.UUID(int=n),
            text=f"말씀 {n}",
            volume="천성경.pdf",
            chunk_id=f"chunk-{n}",
            chunk_index=n,
            work_title="천성경",
            source_label=f"천성경 p.{n}",
            status=status,
        )
        self.session.add(card)
        if user is not None and received_on is not None:
            self.session.add(CardReceipt(user_id=user.id, card_id=card.id, received_on=received_on))
        await self.session.commit()
        return card.id

    def put(self, user: User | None, period_id: uuid.UUID, body: dict):
        self.viewer = user
        return self.client.put(f"{URL}/{period_id}", json=body, headers=XHR)

    def get(self, user: User | None, path: str = ""):
        self.viewer = user
        return self.client.get(URL + path)


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [
        User,
        UserIdentity,
        JeongseongPeriod,
        JeongseongReading,
        WordCard,
        CardReceipt,
        ContentRight,
        JeongseongClosing,
        RuleCutoverRow,
    ]
    tables += [CardCollection, CardCollectionItem]  # 내 책갈피 목록(API-HD-051)이 담긴 모음도 읽는다
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(ContentRight(volume="천성경.pdf", status="allowed", scope_full_text=True, work_title="천성경"))
    await session.commit()
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_jeongseong_closing_service] = lambda: JeongseongClosingService(
        JeongseongClosingRepository(session),
        CardService(CardRepository(session), lambda: TODAY),
        today_fn=lambda: TODAY,
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_jeongseong_closing_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_401_without_login(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    assert ctx.get(None).status_code == 401
    assert ctx.get(None, f"/{period.id}").status_code == 401
    assert ctx.put(None, period.id, {"note": "", "way": "keep"}).status_code == 401


@pytest.mark.asyncio
async def test_save_then_overwrite_is_idempotent(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))  # 12-01 ~ 12-07 completed
    card = await ctx.card(1, me, date(2026, 12, 3))

    res = ctx.put(
        me, period.id, {"note": "  고마운 한 주  ", "card_id": str(card), "way": "share", "closed_on": "2026-12-08"}
    )
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["cache-control"]
    assert res.json() == {
        "period_id": str(period.id),
        "topic": "감사",
        "duration_days": 7,
        "started_on": "2026-12-01",
        "ended_on": "2026-12-07",
        "closed_on": "2026-12-08",
        "note": "고마운 한 주",
        "card_id": str(card),
        "way": "share",
    }

    # 다시 맺으면 덮어쓴다 — closed_on 을 빼면 처음 맺은 날 그대로
    res = ctx.put(me, period.id, {"note": "", "card_id": None, "way": "keep"})
    assert res.status_code == 200, res.text
    assert (res.json()["closed_on"], res.json()["note"], res.json()["card_id"], res.json()["way"]) == (
        "2026-12-08",
        "",
        None,
        "keep",
    )
    count = (await ctx.session.exec(select(func.count()).select_from(JeongseongClosing))).one()
    assert count == 1


@pytest.mark.asyncio
async def test_other_users_or_missing_period_404(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    theirs = await ctx.period(other, date(2026, 12, 1))
    body = {"note": "", "way": "keep"}
    assert ctx.put(me, theirs.id, body).status_code == 404
    assert ctx.put(me, uuid.uuid4(), body).status_code == 404
    assert ctx.put(other, theirs.id, body).status_code == 200
    assert ctx.get(me, f"/{theirs.id}").status_code == 404  # 남의 맺기
    mine = await ctx.period(me, date(2026, 11, 1))
    assert ctx.get(me, f"/{mine.id}").status_code == 404  # 맺지 않은 기간


@pytest.mark.asyncio
async def test_active_period_before_last_day_cannot_close(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 10), status="active")  # 끝날 12-16
    assert ctx.put(me, period.id, {"note": "", "way": "keep"}).status_code == 409


@pytest.mark.asyncio
async def test_active_period_on_last_day_can_close(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 8), status="active")  # 끝날 12-14 = 오늘
    res = ctx.put(me, period.id, {"note": "", "way": "keep"})
    assert res.status_code == 200, res.text
    assert res.json()["ended_on"] == "2026-12-14"


@pytest.mark.asyncio
async def test_abandoned_period_closes_early_up_to_closed_on(ctx: Ctx):
    """이른 맺기 — 웹은 그만두기(DELETE /me/jeongseong) 뒤에 맺는다. ended_on 은 맺은 날까지."""
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1), days=21, status="abandoned")  # 끝날 12-21
    res = ctx.put(me, period.id, {"note": "", "way": "keep"})
    assert res.status_code == 200, res.text
    assert res.json()["ended_on"] == "2026-12-14"


@pytest.mark.asyncio
async def test_card_must_be_received(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    not_mine = await ctx.card(2, other, date(2026, 12, 2))
    assert ctx.put(me, period.id, {"note": "", "card_id": str(not_mine), "way": "share"}).status_code == 422
    assert ctx.put(me, period.id, {"note": "", "card_id": str(uuid.uuid4()), "way": "share"}).status_code == 422


@pytest.mark.asyncio
async def test_note_limit_and_way(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    assert ctx.put(me, period.id, {"note": "가" * 41, "way": "keep"}).status_code == 422
    assert ctx.put(me, period.id, {"note": "가" * 40, "way": "keep"}).status_code == 200
    assert ctx.put(me, period.id, {"note": "", "way": "send"}).status_code == 422


@pytest.mark.asyncio
async def test_closed_on_range(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    body = {"note": "", "way": "keep"}
    assert ctx.put(me, period.id, {**body, "closed_on": "2026-11-30"}).status_code == 422  # 시작 전
    assert ctx.put(me, period.id, {**body, "closed_on": "2026-12-15"}).status_code == 422  # 내일
    assert ctx.put(me, period.id, {**body, "closed_on": "2026-12-01"}).status_code == 200
    assert ctx.put(me, period.id, {**body, "closed_on": "2026-12-14"}).status_code == 200


@pytest.mark.asyncio
async def test_list_newest_closed_first_and_only_mine(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    first = await ctx.period(me, date(2026, 10, 1))
    second = await ctx.period(me, date(2026, 11, 1))
    theirs = await ctx.period(other, date(2026, 11, 1))
    ctx.put(me, second.id, {"note": "둘째", "way": "keep", "closed_on": "2026-11-08"})
    ctx.put(me, first.id, {"note": "첫째", "way": "keep", "closed_on": "2026-10-07"})
    ctx.put(other, theirs.id, {"note": "남의 것", "way": "keep"})

    res = ctx.get(me)
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["cache-control"]
    items = res.json()["items"]
    assert [i["note"] for i in items] == ["둘째", "첫째"]
    assert set(res.json()) == {"items"}  # 개수·연속 필드 없음
    assert set(items[0]) == {"period_id", "topic", "duration_days", "started_on", "ended_on", "closed_on", "note"}


@pytest.mark.asyncio
async def test_detail_has_chosen_card_and_cards_received_in_period(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))  # 12-01 ~ 12-07
    before = await ctx.card(1, me, date(2026, 11, 30))
    later = await ctx.card(2, me, date(2026, 12, 6))
    earlier = await ctx.card(3, me, date(2026, 12, 2))
    await ctx.card(4, me, date(2026, 12, 8))  # 끝난 뒤
    await ctx.card(5, me, date(2026, 12, 3), status="retired")  # 내려간 카드는 보이지 않는다
    assert before
    ctx.put(me, period.id, {"note": "한 줄", "card_id": str(later), "way": "share", "closed_on": "2026-12-07"})

    res = ctx.get(me, f"/{period.id}")
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["cache-control"]
    body = res.json()
    assert (body["resolution"], body["way"], body["note"], body["ended_on"]) == (
        "날마다 한 줄",
        "share",
        "한 줄",
        "2026-12-07",
    )
    assert body["card"]["card"]["id"] == str(later)
    assert body["card"]["received_on"] == "2026-12-06"
    assert body["card"]["card"]["can_read_full_text"] is True
    assert "collection_ids" not in body["card"]  # 내 책갈피 목록(API-HD-051)에만 붙는 값은 싣지 않는다
    assert [(r["card"]["id"], r["received_on"]) for r in body["received"]] == [
        (str(earlier), "2026-12-02"),
        (str(later), "2026-12-06"),
    ]


@pytest.mark.asyncio
async def test_detail_card_null_when_none_chosen(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    ctx.put(me, period.id, {"note": "", "way": "keep"})
    body = ctx.get(me, f"/{period.id}").json()
    assert (body["card"], body["received"]) == (None, [])


@pytest.mark.asyncio
async def test_account_deletion_purges_closings_before_periods():
    """API-HD-011 — 맺기 purger 가 기간 purger 보다 먼저 등록되고, FK 를 켠 DB 에서 그 순서로 지워진다."""
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(engine.sync_engine, "connect")
    def _fk_on(dbapi_conn, _record) -> None:  # pyright: ignore[reportUnusedFunction]
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    tables = [
        User,
        OfficialJeongseong,
        JeongseongPeriod,
        JeongseongReading,
        ClientErrorEvent,
        WordCard,
        JeongseongClosing,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    assert (
        await (await session.connection()).execute(text("PRAGMA foreign_keys"))
    ).scalar_one() == 1  # FK 를 실제로 검사한다
    me = User(email="me@example.com", password_hash="x", display_name="나")
    other = User(email="other@example.com", password_hash="x", display_name="남")
    session.add_all([me, other])
    await session.commit()
    for user in (me, other):
        period = JeongseongPeriod(
            user_id=user.id, topic="감사", duration_days=7, started_on=date(2026, 12, 1), status="completed"
        )
        session.add(period)
        await session.commit()
        session.add(
            JeongseongClosing(
                period_id=period.id, user_id=user.id, note="한 줄", way="keep", closed_on=date(2026, 12, 7)
            )
        )
        await session.commit()

    closings, periods = JeongseongClosingRepository(session), JeongseongRepository(session)

    class _Noop:
        async def delete_for_user(self, _user_id) -> None:
            return None

    noop = _Noop()
    purgers = await get_user_data_purgers(
        missions=noop,  # pyright: ignore[reportArgumentType]
        jeongseong_closings=closings,
        jeongseong=periods,
        notifications=noop,  # pyright: ignore[reportArgumentType]
        library=noop,  # pyright: ignore[reportArgumentType]
        cards=noop,  # pyright: ignore[reportArgumentType]
        card_collections=noop,  # pyright: ignore[reportArgumentType]
        public_questions=noop,  # pyright: ignore[reportArgumentType]
        asks=noop,  # pyright: ignore[reportArgumentType]
        shares=noop,  # pyright: ignore[reportArgumentType]
        meditation_records=noop,  # pyright: ignore[reportArgumentType]
        notes=noop,  # pyright: ignore[reportArgumentType]
        read_ranges=noop,  # pyright: ignore[reportArgumentType]
        user_prefs=noop,  # pyright: ignore[reportArgumentType]
        recent_searches=noop,  # pyright: ignore[reportArgumentType]
        user_personal=noop,  # pyright: ignore[reportArgumentType]
        weekly_bookmarks=noop,  # pyright: ignore[reportArgumentType]
    )
    assert purgers.index(closings) < purgers.index(periods)
    for purger in purgers:
        await purger.delete_for_user(me.id)
    await session.commit()

    rows = (await session.exec(select(JeongseongClosing))).all()
    assert [r.user_id for r in rows] == [other.id]
    await session.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_put_requires_csrf_header(ctx: Ctx):
    me = await ctx.user()
    period = await ctx.period(me, date(2026, 12, 1))
    ctx.viewer = me
    assert ctx.client.put(f"{URL}/{period.id}", json={"note": "", "way": "keep"}).status_code == 403


def test_alembic_has_single_head():
    from pathlib import Path

    from alembic.config import Config
    from alembic.script import ScriptDirectory

    root = Path(__file__).resolve().parents[1]
    config = Config(str(root / "alembic.ini"))
    config.set_main_option("script_location", str(root / "alembic"))
    assert ScriptDirectory.from_config(config).get_heads() == ["c3a91e5d7f20"]
