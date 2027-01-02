"""공식 정성 (ENT-HD-038, API-HD-129~133·138) — 관리자 등록·수정 잠금·겹침, 공개 조회, 함께하기·그만하기, 종류별 active 1건."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import today_kst
from app.core.common.database import get_async_session
from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAuditLog, AdminUser
from app.modules.hoondok.dependencies import get_today_fn
from app.modules.hoondok.models import JeongseongClosing, JeongseongPeriod, MissionLog, OfficialJeongseong
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow  # noqa: F401 — 별 조건이 읽는 표를 metadata 에 올린다
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

TODAY = date(2026, 12, 17)
XHR = {"X-Requested-With": "XMLHttpRequest"}
ADMIN_PATH = "/admin/hoondok/official-jeongseongs"


class Ctx:
    client: TestClient
    factory: async_sessionmaker[AsyncSession]
    user: User
    role: str
    today: date


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                User.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                AdminUser.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                AdminAuditLog.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                OfficialJeongseong.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                JeongseongPeriod.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                JeongseongClosing.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                MissionLog.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                SQLModel.metadata.tables["hoondok_rule_cutovers"],
            ],
        )
    c = Ctx()
    c.factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    c.role = "admin"
    c.today = TODAY
    async with c.factory() as session:
        c.user = User(email="me@example.com", password_hash="x", display_name="효진")
        session.add(c.user)
        await session.commit()

    async def _session():
        async with c.factory() as session:
            yield session

    app.dependency_overrides[get_async_session] = _session
    app.dependency_overrides[get_today_fn] = lambda: lambda: c.today
    app.dependency_overrides[get_current_user] = lambda: c.user
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
        "role": c.role,
    }
    c.client = TestClient(app)
    try:
        yield c
    finally:
        for provider in (get_async_session, get_today_fn, get_current_user, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await engine.dispose()


def _create(c: Ctx, **overrides) -> dict:
    body = {
        "name": "협회 40일 특별정성",
        "intro": "함께 40일 훈독해요",
        "started_on": TODAY.isoformat(),
        "duration_days": 40,
    }
    body.update(overrides)
    res = c.client.post(ADMIN_PATH, json=body, headers=XHR)
    assert res.status_code == 201, res.text
    return res.json()


async def _add_users(c: Ctx, count: int) -> list[User]:
    async with c.factory() as session:
        users = [User(email=f"u{i}@example.com", password_hash="x", display_name=f"u{i}") for i in range(count)]
        session.add_all(users)
        await session.commit()
        return users


async def _periods(c: Ctx) -> list[JeongseongPeriod]:
    async with c.factory() as session:
        result = await session.execute(select(JeongseongPeriod).order_by(col(JeongseongPeriod.created_at)))
        return list(result.scalars().all())


# --- 관리자 (API-HD-129~131) ----------------------------------------------------


async def test_admin_create_lists_with_state_day_and_audit(ctx: Ctx):
    created = _create(ctx, notice_url="https://example.com/notice")
    assert (created["state"], created["today_day"], created["participants"]) == ("ongoing", 1, 0)
    assert created["end_on"] == (TODAY + timedelta(days=39)).isoformat()

    items = ctx.client.get(ADMIN_PATH).json()["items"]
    assert [i["id"] for i in items] == [created["id"]]
    async with ctx.factory() as session:
        logs = (await session.execute(select(AdminAuditLog))).scalars().all()
    assert [log.action for log in logs] == ["official_jeongseong.create"]


async def test_admin_overlap_is_409_and_adjacent_is_allowed(ctx: Ctx):
    _create(ctx, duration_days=10)
    res = ctx.client.post(
        ADMIN_PATH,
        json={
            "name": "겹침",
            "intro": "소개",
            "started_on": (TODAY + timedelta(days=9)).isoformat(),
            "duration_days": 5,
        },
        headers=XHR,
    )
    assert res.status_code == 409
    _create(ctx, name="다음", started_on=(TODAY + timedelta(days=10)).isoformat(), duration_days=5)


@pytest.mark.parametrize(
    "overrides",
    [
        {"started_on": (TODAY - timedelta(days=1)).isoformat()},
        {"duration_days": 0},
        {"duration_days": 366},
        {"notice_url": "http://example.com"},
    ],
    ids=["past-start", "zero-days", "over-365", "not-https"],
)
async def test_admin_create_validation_is_422(ctx: Ctx, overrides: dict):
    body = {"name": "정성", "intro": "소개", "started_on": TODAY.isoformat(), "duration_days": 40, **overrides}
    assert ctx.client.post(ADMIN_PATH, json=body, headers=XHR).status_code == 422


async def test_admin_after_start_locks_dates_but_allows_rename(ctx: Ctx):
    created = _create(ctx)
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    path = f"{ADMIN_PATH}/{created['id']}"

    assert ctx.client.patch(path, json={"duration_days": 30}, headers=XHR).status_code == 409
    assert (
        ctx.client.patch(path, json={"started_on": (TODAY + timedelta(days=1)).isoformat()}, headers=XHR).status_code
        == 409
    )
    # 같은 값을 다시 보내는 폼은 막지 않는다.
    assert ctx.client.patch(path, json={"duration_days": 40}, headers=XHR).status_code == 200

    res = ctx.client.patch(path, json={"name": "협회 새 이름", "intro": "새 소개"}, headers=XHR)
    assert res.status_code == 200
    assert (res.json()["name"], res.json()["participants"]) == ("협회 새 이름", 1)
    (period,) = await _periods(ctx)
    assert period.topic == "협회 새 이름"  # 참여 행 주제도 맞춘다


async def test_admin_before_start_can_move_dates_and_syncs_participants(ctx: Ctx):
    created = _create(ctx, started_on=(TODAY + timedelta(days=3)).isoformat())
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)

    res = ctx.client.patch(
        f"{ADMIN_PATH}/{created['id']}",
        json={"started_on": (TODAY + timedelta(days=5)).isoformat(), "duration_days": 21},
        headers=XHR,
    )

    assert res.status_code == 200
    (period,) = await _periods(ctx)
    assert (period.started_on, period.duration_days) == (TODAY + timedelta(days=5), 21)


async def test_admin_update_unknown_is_404(ctx: Ctx):
    assert ctx.client.patch(f"{ADMIN_PATH}/{uuid.uuid4()}", json={"name": "x"}, headers=XHR).status_code == 404


async def test_viewer_can_list_but_not_write(ctx: Ctx):
    created = _create(ctx)
    ctx.role = "viewer"
    assert ctx.client.get(ADMIN_PATH).status_code == 200
    body = {"name": "정성", "intro": "소개", "started_on": (TODAY + timedelta(days=60)).isoformat(), "duration_days": 5}
    assert ctx.client.post(ADMIN_PATH, json=body, headers=XHR).status_code == 403
    assert ctx.client.patch(f"{ADMIN_PATH}/{created['id']}", json={"name": "x"}, headers=XHR).status_code == 403


async def test_admin_write_without_csrf_header_is_403(ctx: Ctx):
    body = {"name": "정성", "intro": "소개", "started_on": TODAY.isoformat(), "duration_days": 5}
    assert ctx.client.post(ADMIN_PATH, json=body).status_code == 403


# --- 공개 (API-HD-132) ------------------------------------------------------------


async def test_public_current_is_null_without_official(ctx: Ctx):
    assert ctx.client.get("/hoondok/official-jeongseong").json() == {"official": None}


async def test_public_current_prefers_ongoing_then_nearest_upcoming(ctx: Ctx):
    _create(ctx, name="나중", started_on=(TODAY + timedelta(days=30)).isoformat(), duration_days=5)
    _create(ctx, name="곧", started_on=(TODAY + timedelta(days=3)).isoformat(), duration_days=5)
    official = ctx.client.get("/hoondok/official-jeongseong").json()["official"]
    assert (official["name"], official["state"], official["today_day"]) == ("곧", "upcoming", None)

    ctx.today = TODAY + timedelta(days=4)
    official = ctx.client.get("/hoondok/official-jeongseong").json()["official"]
    assert (official["name"], official["state"], official["today_day"]) == ("곧", "ongoing", 2)


async def test_public_participants_hidden_under_ten(ctx: Ctx):
    created = _create(ctx)
    async with ctx.factory() as session:
        for user in await _add_users(ctx, 9):
            session.add(
                JeongseongPeriod(
                    user_id=user.id, topic="t", duration_days=40, started_on=TODAY, official_id=uuid.UUID(created["id"])
                )
            )
        await session.commit()
    assert ctx.client.get("/hoondok/official-jeongseong").json()["official"]["participants"] is None

    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    assert ctx.client.get("/hoondok/official-jeongseong").json()["official"]["participants"] == 10


async def test_public_participants_follow_together_min_count(ctx: Ctx, monkeypatch: pytest.MonkeyPatch):
    # 함께 읽기(API-HD-029)와 같은 기준 인원 설정을 쓴다(DEC-PWA-040)
    assert settings.hoondok_together_min_count == 10
    monkeypatch.setattr(settings, "hoondok_together_min_count", 1)
    created = _create(ctx)
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    assert ctx.client.get("/hoondok/official-jeongseong").json()["official"]["participants"] == 1


# --- 함께하기·그만하기 (API-HD-133·138) ------------------------------------------


async def test_join_is_idempotent_and_coexists_with_personal(ctx: Ctx):
    # 참여일은 저장 시각에서 계산하므로 이 사례의 시작일과 서비스 날짜도 같은 날로 맞춘다.
    ctx.today = today_kst()
    created = _create(ctx, started_on=ctx.today.isoformat())
    personal = ctx.client.post("/hoondok/me/jeongseong", json={"topic": "감사", "duration_days": 21}, headers=XHR)
    assert personal.status_code == 201, personal.text

    first = ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    again = ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)

    assert first.status_code == again.status_code == 201
    assert first.json()["id"] == again.json()["id"]
    assert (first.json()["name"], first.json()["today_day"], first.json()["joined_on"]) == (
        "협회 40일 특별정성",
        1,
        ctx.today.isoformat(),
    )
    current = ctx.client.get("/hoondok/me/jeongseong").json()
    assert current["period"]["topic"] == "감사"  # 개인 정성은 그대로
    assert current["official"]["official_id"] == created["id"]


async def test_join_not_current_is_409_and_unknown_is_404(ctx: Ctx):
    _create(ctx, duration_days=5)
    later = _create(ctx, name="나중", started_on=(TODAY + timedelta(days=30)).isoformat(), duration_days=5)
    path = "/hoondok/me/official-jeongseong"
    assert ctx.client.post(path, json={"official_id": later["id"]}, headers=XHR).status_code == 409
    assert ctx.client.post(path, json={"official_id": str(uuid.uuid4())}, headers=XHR).status_code == 404


async def test_join_requires_csrf_header(ctx: Ctx):
    created = _create(ctx)
    assert ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}).status_code == 403


async def test_leave_abandons_then_404(ctx: Ctx):
    created = _create(ctx)
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)

    assert ctx.client.delete("/hoondok/me/official-jeongseong", headers=XHR).status_code == 204
    assert ctx.client.delete("/hoondok/me/official-jeongseong", headers=XHR).status_code == 404
    (period,) = await _periods(ctx)
    assert period.status == "abandoned"
    assert ctx.client.get("/hoondok/me/jeongseong").json()["official"] is None


async def test_ended_official_completes_and_stays_in_garden(ctx: Ctx):
    created = _create(ctx, duration_days=3)
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)

    ctx.today = TODAY + timedelta(days=3)  # 끝날(TODAY+2) 다음 날
    assert ctx.client.get("/hoondok/me/jeongseong").json()["official"] is None

    (period,) = await _periods(ctx)
    assert period.status == "completed"
    async with ctx.factory() as session:
        closings = (await session.execute(select(JeongseongClosing))).scalars().all()
    assert [closing.period_id for closing in closings] == [period.id]


async def test_last_day_close_by_user_then_next_day_keeps_single_closing(ctx: Ctx):
    """마지막 날 웹 마치기 화면이 참여 행으로 마친 기록(API-HD-097)을 남기고, 다음 날 저절로 마칠 때 겹치지 않는다."""
    created = _create(ctx, duration_days=3)
    joined = ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR).json()

    ctx.today = TODAY + timedelta(days=2)  # 마지막 날
    current = ctx.client.get("/hoondok/me/jeongseong").json()["official"]
    assert (current["today_day"], current["duration_days"]) == (3, 3)
    res = ctx.client.put(
        f"/hoondok/me/jeongseong/closings/{joined['id']}", json={"note": "", "way": "keep"}, headers=XHR
    )
    assert res.status_code == 200, res.text
    items = ctx.client.get("/hoondok/me/jeongseong/closings").json()["items"]
    assert [i["period_id"] for i in items] == [joined["id"]]

    ctx.today = TODAY + timedelta(days=3)
    assert ctx.client.get("/hoondok/me/jeongseong").json()["official"] is None
    (period,) = await _periods(ctx)
    assert period.status == "completed"
    async with ctx.factory() as session:
        closings = (await session.execute(select(JeongseongClosing))).scalars().all()
    assert [(c.period_id, c.closed_on) for c in closings] == [(period.id, TODAY + timedelta(days=2))]


async def test_ended_official_survives_concurrent_completion(ctx: Ctx, monkeypatch: pytest.MonkeyPatch):
    """끝난 공식 정성을 두 요청이 같이 읽어도(홈·정원 동시 조회) 500 없이 한 번만 마친 기록이 남는다."""
    created = _create(ctx, duration_days=3)
    ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    ctx.today = TODAY + timedelta(days=3)
    original = JeongseongRepository.add_closing_if_missing

    async def racing(self: JeongseongRepository, period: JeongseongPeriod, closed_on: date) -> None:
        await original(self, period, closed_on)
        # 이 요청이 커밋하기 전에 다른 요청이 먼저 같은 기간을 마쳤다.
        async with ctx.factory() as other:
            other.add(
                JeongseongClosing(period_id=period.id, user_id=period.user_id, note="", way="keep", closed_on=closed_on)
            )
            row = await other.get(JeongseongPeriod, period.id)
            assert row is not None
            row.status = "completed"
            await other.commit()

    monkeypatch.setattr(JeongseongRepository, "add_closing_if_missing", racing)
    res = ctx.client.get("/hoondok/me/jeongseong")
    assert res.status_code == 200, res.text
    assert res.json()["official"] is None

    (period,) = await _periods(ctx)
    assert period.status == "completed"
    async with ctx.factory() as session:
        closings = (await session.execute(select(JeongseongClosing))).scalars().all()
    assert len(closings) == 1


async def test_join_double_submit_returns_first_row(ctx: Ctx, monkeypatch: pytest.MonkeyPatch):
    """함께하기를 동시에 두 번 눌러도 먼저 들어간 행을 201 로 돌려준다(부분 unique 위반 뒤 500 없음)."""
    created = _create(ctx)
    original = JeongseongRepository.create

    async def racing(self: JeongseongRepository, period: JeongseongPeriod) -> JeongseongPeriod:
        async with ctx.factory() as other:
            other.add(
                JeongseongPeriod(
                    user_id=period.user_id,
                    topic=period.topic,
                    duration_days=period.duration_days,
                    started_on=period.started_on,
                    official_id=period.official_id,
                )
            )
            await other.commit()
        return await original(self, period)

    monkeypatch.setattr(JeongseongRepository, "create", racing)
    res = ctx.client.post("/hoondok/me/official-jeongseong", json={"official_id": created["id"]}, headers=XHR)
    assert res.status_code == 201, res.text
    assert res.json()["official_id"] == created["id"]
    assert len(await _periods(ctx)) == 1


async def test_late_joiner_counts_progress_from_join_day(ctx: Ctx):
    created = _create(ctx, duration_days=10)
    ctx.today = TODAY + timedelta(days=4)
    async with ctx.factory() as session:
        session.add(
            JeongseongPeriod(
                user_id=ctx.user.id,
                topic="협회 40일 특별정성",
                duration_days=10,
                started_on=TODAY,
                official_id=uuid.UUID(created["id"]),
                created_at=datetime(2026, 12, 21, 3, 0, tzinfo=UTC),  # KST 12:00, 5일차
            )
        )
        await session.commit()

    official = ctx.client.get("/hoondok/me/jeongseong").json()["official"]

    assert (official["today_day"], official["joined_on"]) == (5, (TODAY + timedelta(days=4)).isoformat())
    assert official["progress"]["missed_days"] == 0  # 함께하기 전 날은 빠진 날로 세지 않는다


# --- 종류별 active 1건 (부분 unique 두 개) -------------------------------------------


async def test_partial_uniques_are_per_kind(ctx: Ctx):
    created = _create(ctx)
    official_id = uuid.UUID(created["id"])

    def period(official: uuid.UUID | None) -> JeongseongPeriod:
        return JeongseongPeriod(
            user_id=ctx.user.id, topic="t", duration_days=21, started_on=TODAY, official_id=official
        )

    async with ctx.factory() as session:
        session.add_all([period(None), period(official_id)])
        await session.commit()  # 개인 1 + 공식 1 은 함께 active

    for kind in (None, official_id):
        async with ctx.factory() as session:
            session.add(period(kind))
            with pytest.raises(IntegrityError):
                await session.commit()
