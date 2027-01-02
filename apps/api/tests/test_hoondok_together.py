"""훈독 API-HD-029 GET /hoondok/today/together — 익명 완료자 수 · 10명 기준 숨김 · kind/날짜/탈퇴 제외 · KST 경계 · 캐시."""

from __future__ import annotations

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import today_kst
from app.main import app
from app.modules.hoondok.dependencies import get_together_service
from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.hoondok.practice.schemas import TogetherTodayResponse
from app.modules.hoondok.practice.together_service import TogetherService, clear_together_cache
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow  # noqa: F401 — 별 조건이 읽는 표를 metadata 에 올린다
from app.modules.identity.models import User

TODAY = date(2026, 9, 23)
MIN_COUNT = 10


@pytest.fixture
async def repo():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[User.__table__, MissionLog.__table__, SQLModel.metadata.tables["hoondok_rule_cutovers"]],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    clear_together_cache()
    try:
        yield MissionLogRepository(session)
    finally:
        clear_together_cache()
        await session.close()
        await engine.dispose()


async def _user(repo: MissionLogRepository, *, deleted: bool = False) -> uuid.UUID:
    user = User(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash="x",
        display_name="식구",
        deleted_at=datetime(2026, 9, 1, tzinfo=UTC) if deleted else None,
    )
    repo.session.add(user)
    await repo.session.commit()
    return user.id


async def _done(repo: MissionLogRepository, user_id: uuid.UUID, *, day: date = TODAY, kind: str = "read") -> None:
    await repo.create(MissionLog(user_id=user_id, mission_date=day, kind=kind))


async def _users_done(repo: MissionLogRepository, n: int) -> None:
    for _ in range(n):
        await _done(repo, await _user(repo))


def _service(repo: MissionLogRepository, **kwargs) -> TogetherService:
    kwargs.setdefault("cache_seconds", 0)
    return TogetherService(repo, min_count=MIN_COUNT, today_fn=lambda: TODAY, **kwargs)


# --- 기준 인원 -----------------------------------------------------------


@pytest.mark.asyncio
async def test_zero_is_hidden(repo: MissionLogRepository):
    res = await _service(repo).get_today()
    assert (res.date, res.count, res.is_shown, res.threshold) == (TODAY, None, False, MIN_COUNT)


@pytest.mark.asyncio
async def test_nine_is_hidden_and_count_not_sent(repo: MissionLogRepository):
    await _users_done(repo, 9)
    assert await repo.count_users_on(TODAY, "read") == 9
    res = await _service(repo).get_today()
    assert res.count is None and res.is_shown is False
    assert "count" in res.model_dump() and res.model_dump()["count"] is None


@pytest.mark.asyncio
async def test_ten_is_shown(repo: MissionLogRepository):
    await _users_done(repo, 10)
    res = await _service(repo).get_today()
    assert res.count == 10 and res.is_shown is True


# --- 집계 규칙 -----------------------------------------------------------


@pytest.mark.asyncio
async def test_same_user_counts_once(repo: MissionLogRepository):
    """unique 제약이 있어도 DISTINCT 로 센다 — 한 사용자가 read·pray·study 를 다 해도 read 1명."""
    uid = await _user(repo)
    for kind in ("read", "pray", "study"):
        await _done(repo, uid, kind=kind)
    assert await repo.count_users_on(TODAY, "read") == 1


@pytest.mark.asyncio
async def test_other_kinds_excluded(repo: MissionLogRepository):
    await _done(repo, await _user(repo), kind="pray")
    await _done(repo, await _user(repo), kind="study")
    await _done(repo, await _user(repo), kind="read")
    assert await repo.count_users_on(TODAY, "read") == 1


@pytest.mark.asyncio
async def test_yesterday_excluded(repo: MissionLogRepository):
    await _done(repo, await _user(repo), day=TODAY - timedelta(days=1))
    await _done(repo, await _user(repo), day=TODAY + timedelta(days=1))
    await _done(repo, await _user(repo))
    assert await repo.count_users_on(TODAY, "read") == 1


@pytest.mark.asyncio
async def test_deleted_users_excluded(repo: MissionLogRepository):
    await _users_done(repo, 9)
    await _done(repo, await _user(repo, deleted=True))
    res = await _service(repo).get_today()
    assert res.is_shown is False and res.count is None
    assert await repo.count_users_on(TODAY, "read") == 9


# --- 미션별 수 -------------------------------------------------------------


@pytest.mark.asyncio
async def test_missions_counted_per_kind_with_same_threshold(repo: MissionLogRepository):
    """meditate 12명(보임) · study 9명(숨김) · pray 0명(숨김). 한 사람이 여러 미션을 하면 미션마다 1명씩."""
    users = [await _user(repo) for _ in range(12)]
    for uid in users:
        await _done(repo, uid, kind="meditate")
    for uid in users[:9]:
        await _done(repo, uid, kind="study")
    await _done(repo, await _user(repo, deleted=True), kind="meditate")  # 탈퇴자는 빠진다
    res = await _service(repo).get_today()
    by_kind = {m.kind: (m.count, m.is_shown) for m in res.missions}
    assert [m.kind for m in res.missions] == ["meditate", "read", "study", "pray"]
    assert by_kind == {
        "meditate": (12, True),
        "read": (None, False),
        "study": (None, False),
        "pray": (None, False),
    }
    assert (res.count, res.is_shown) == (12, True)  # count 는 별이 켜진 사람 수(any_count 와 같다)


@pytest.mark.asyncio
async def test_any_count_is_distinct_union_of_star_kinds(repo: MissionLogRepository):
    """훈독 6명 + 말씀 읽기 6명(그중 3명은 두 미션 모두) → 9명. 기도만 한 사람·탈퇴자는 빠진다."""
    users = [await _user(repo) for _ in range(9)]
    for uid in users[:6]:
        await _done(repo, uid, kind="meditate")
    for uid in users[3:]:
        await _done(repo, uid, kind="study")
    await _done(repo, await _user(repo), kind="pray")
    await _done(repo, await _user(repo, deleted=True), kind="read")
    res = await _service(repo).get_today()
    assert (res.any_count, res.any_is_shown) == (None, False)  # 9명 < 10

    await _done(repo, await _user(repo), kind="read")
    res = await _service(repo).get_today()
    assert (res.any_count, res.any_is_shown) == (10, True)
    # 미션마다는 아직 기준 미만이라 숨김 — 합친 한 줄만 보인다
    assert all(not m.is_shown for m in res.missions)


@pytest.mark.asyncio
async def test_any_count_shares_cache(repo: MissionLogRepository):
    now = [1000.0]
    service = _service(repo, cache_seconds=60, clock=lambda: now[0])
    for _ in range(10):
        await _done(repo, await _user(repo), kind="meditate")
    assert (await service.get_today()).any_count == 10
    await _done(repo, await _user(repo), kind="study")
    now[0] += 30
    assert (await service.get_today()).any_count == 10
    now[0] += 31
    assert (await service.get_today()).any_count == 11


@pytest.mark.asyncio
async def test_missions_share_cache(repo: MissionLogRepository):
    now = [1000.0]
    service = _service(repo, cache_seconds=60, clock=lambda: now[0])
    for _ in range(10):
        await _done(repo, await _user(repo), kind="study")
    first = {m.kind: m.count for m in (await service.get_today()).missions}
    await _done(repo, await _user(repo), kind="study")
    now[0] += 30
    assert {m.kind: m.count for m in (await service.get_today()).missions} == first
    now[0] += 31
    assert next(m.count for m in (await service.get_today()).missions if m.kind == "study") == 11


# --- 서비스 하루 경계 (UTC 20:00 = KST 05:00) ---------------------------------


@pytest.mark.asyncio
async def test_kst_boundary_at_utc_20(repo: MissionLogRepository):
    before = datetime(2026, 9, 23, 19, 59, 59, tzinfo=UTC)  # KST 9/24 04:59:59 → 9/23 몫
    after = datetime(2026, 9, 23, 20, 0, 0, tzinfo=UTC)  # KST 9/24 05:00:00
    assert today_kst(before) == date(2026, 9, 23)
    assert today_kst(after) == date(2026, 9, 24)

    for _ in range(10):
        await _done(repo, await _user(repo), day=date(2026, 9, 23))

    def at(moment: datetime) -> TogetherService:
        return TogetherService(repo, min_count=MIN_COUNT, cache_seconds=0, today_fn=lambda: today_kst(moment))

    res_before = await at(before).get_today()
    res_after = await at(after).get_today()
    assert (res_before.date, res_before.count) == (date(2026, 9, 23), 10)
    assert (res_after.date, res_after.count, res_after.is_shown) == (date(2026, 9, 24), None, False)


# --- 캐시 ---------------------------------------------------------------


@pytest.mark.asyncio
async def test_cache_holds_value_until_ttl(repo: MissionLogRepository):
    now = [1000.0]
    service = _service(repo, cache_seconds=60, clock=lambda: now[0])
    await _users_done(repo, 10)
    assert (await service.get_today()).count == 10

    await _users_done(repo, 1)
    now[0] += 59
    assert (await service.get_today()).count == 10  # 60초 안에는 캐시값
    now[0] += 2
    assert (await service.get_today()).count == 11  # 만료 뒤 다시 집계


@pytest.mark.asyncio
async def test_cache_disabled_reads_every_time(repo: MissionLogRepository):
    service = _service(repo, cache_seconds=0)
    await _users_done(repo, 10)
    assert (await service.get_today()).count == 10
    await _users_done(repo, 1)
    assert (await service.get_today()).count == 11


# --- router --------------------------------------------------------------


class _FixedService:
    def __init__(self, count: int) -> None:
        self.count = count

    async def get_today(self):
        is_shown = self.count >= MIN_COUNT
        return TogetherTodayResponse(
            date=TODAY, count=self.count if is_shown else None, is_shown=is_shown, threshold=MIN_COUNT
        )


@pytest.mark.parametrize(
    ("count", "expected"),
    [
        (
            1284,
            {
                "date": "2026-09-23",
                "count": 1284,
                "is_shown": True,
                "threshold": 10,
                "missions": [],
                "any_count": None,
                "any_is_shown": False,
            },
        ),
        (
            3,
            {
                "date": "2026-09-23",
                "count": None,
                "is_shown": False,
                "threshold": 10,
                "missions": [],
                "any_count": None,
                "any_is_shown": False,
            },
        ),
    ],
)
def test_router_public_no_auth(count: int, expected: dict):
    app.dependency_overrides[get_together_service] = lambda: _FixedService(count)
    try:
        res = TestClient(app).get("/hoondok/today/together")  # 쿠키 없이도 200
    finally:
        app.dependency_overrides.pop(get_together_service, None)
    assert res.status_code == 200
    assert res.json() == expected
