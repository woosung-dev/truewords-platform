"""네 단계 훈독 기록 (API-HD-094) — 저장·조회 · 오늘 편성분만 · 인증·CSRF · 검증 · 손님 진행 규칙 · 마침 기록 · 계정 삭제."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.ai_daily_models import AiDailySchedule
from app.modules.hoondok.dependencies import get_mission_service
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_router import get_meditation_record_service
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import DailyReading, MissionLog
from app.modules.hoondok.practice.repository import DailyReadingRepository, MissionLogRepository
from app.modules.hoondok.practice.service import MissionService
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
TODAY = date(2026, 12, 14)
CONTENT = uuid.UUID(int=91)
URL = "/hoondok/me/meditate/record"


def progress(**over) -> dict:
    base = {
        "v": 2,
        "at": 2,
        "short": False,
        "completed": [1],
        "skipped": [],
        "choice": {"find": 3, "act": None},
        "lines": {"find": "주는 사랑을 떠올렸다", "act": ""},
        "prayed": False,
        "finished": False,
        "marks": ["0:3-12"],
    }
    return {**base, **over}


def done(**over) -> dict:
    return progress(at=4, completed=[1, 2, 3, 4], prayed=True, finished=True, **over)


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    def as_user(self, user: User | None) -> Ctx:
        self.viewer = user
        return self

    async def user(self, name: str = "나") -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name=name)
        self.session.add(user)
        await self.session.commit()
        return user

    def put(self, user: User | None, prog: dict, source: str = "user", content: uuid.UUID = CONTENT):
        self.as_user(user)
        body = {"content_id": str(content), "progress": prog, "source": source}
        return self.client.put(URL, headers=XHR, json=body)

    async def rows(self) -> list[MeditationRecordRow]:
        return list((await self.session.execute(select(MeditationRecordRow))).scalars().all())

    async def logs(self, user_id: uuid.UUID) -> list[MissionLog]:
        q = select(MissionLog).where(MissionLog.user_id == user_id, MissionLog.kind == "meditate")
        return list((await self.session.execute(q)).scalars().all())


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, UserIdentity, MissionLog, DailyReading, AiDailySchedule, MeditationRecordRow, RuleCutoverRow]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(AiDailySchedule(day=TODAY, content_id=CONTENT))
    await session.commit()
    c = Ctx(TestClient(app), session)

    app.dependency_overrides[get_meditation_record_service] = lambda: MeditationRecordService(
        MeditationRecordRepository(session), MissionLogRepository(session), today_fn=lambda: TODAY
    )
    app.dependency_overrides[get_mission_service] = lambda: MissionService(
        MissionLogRepository(session), DailyReadingRepository(session), today_fn=lambda: TODAY
    )
    # get_current_user 는 실제 의존성 그대로 — 사용자가 없으면 401
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_meditation_record_service, get_mission_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_save_then_get_and_overwrite_is_idempotent(ctx: Ctx):
    me = await ctx.user()
    assert ctx.as_user(me).client.get(URL).json() == {"record": None}

    res = ctx.put(me, progress(completed=[1, 1], marks=["0:3-12", "0:3-12", "2-1"]))
    assert res.status_code == 200, res.text
    body = res.json()
    assert (body["kept_existing"], body["completion_recorded"]) == (False, False)
    record = body["record"]
    assert record["content_id"] == str(CONTENT) and record["open_date"] == TODAY.isoformat()
    assert record["progress"]["completed"] == [1]  # 중복 제거·정렬
    assert record["progress"]["marks"] == ["0:3-12", "2-1"]  # 중복 제거·순서 유지
    assert record["progress"]["lines"]["find"] == "주는 사랑을 떠올렸다"
    assert record["finished_at"] is None

    got = ctx.client.get(URL)
    assert got.headers["cache-control"] == "private, no-store"
    assert got.json()["record"]["progress"] == record["progress"]

    # 같은 요청 반복 → 같은 결과, 행 1건
    again = ctx.put(me, progress(completed=[1, 1], marks=["0:3-12", "0:3-12", "2-1"])).json()
    assert again["record"]["progress"] == record["progress"]
    newer = ctx.put(me, progress(at=3, completed=[1, 2])).json()
    assert newer["record"]["progress"]["at"] == 3
    assert len(await ctx.rows()) == 1


@pytest.mark.asyncio
async def test_not_today_content_409_and_no_schedule_get_null(ctx: Ctx):
    me = await ctx.user()
    res = ctx.put(me, progress(), content=uuid.uuid4())
    assert res.status_code == 409 and res.json() == {"detail": "오늘 훈독만 저장할 수 있어요"}
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    assert ctx.put(None, progress()).status_code == 401
    assert ctx.as_user(None).client.get(URL).status_code == 401
    body = {"content_id": str(CONTENT), "progress": progress(), "source": "user"}
    assert ctx.as_user(me).client.put(URL, json=body).status_code == 403  # X-Requested-With 없음
    assert await ctx.rows() == []


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "prog",
    [
        progress(lines={"find": "가" * 501, "act": ""}),
        progress(marks=[f"{i}:0-1" for i in range(51)]),
        progress(marks=["처음부터"]),
        progress(completed=[5]),
        progress(skipped=[0]),
        progress(at=5),
        progress(choice={"find": 4, "act": None}),
        progress(v=1),
        progress(finished="yes"),
    ],
)
async def test_validation_422(ctx: Ctx, prog: dict):
    me = await ctx.user()
    assert ctx.put(me, prog).status_code == 422


@pytest.mark.asyncio
async def test_source_must_be_user_or_guest(ctx: Ctx):
    me = await ctx.user()
    assert ctx.put(me, progress(), source="device").status_code == 422
    assert (
        ctx.as_user(me)
        .client.put(URL, headers=XHR, json={"content_id": str(CONTENT), "progress": progress()})
        .status_code
        == 422
    )


@pytest.mark.asyncio
async def test_guest_keeps_finished_record(ctx: Ctx):
    me = await ctx.user()
    first = ctx.put(me, done(lines={"find": "계정에 있던 답", "act": "전화하기"})).json()
    res = ctx.put(me, progress(lines={"find": "손님 때 적은 답", "act": ""}), source="guest").json()
    assert res["kept_existing"] is True and res["completion_recorded"] is True
    assert res["record"]["progress"]["lines"]["find"] == "계정에 있던 답"
    assert res["record"]["updated_at"] == first["record"]["updated_at"]


@pytest.mark.asyncio
async def test_guest_overwrites_unfinished_or_missing(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user("다른 사람")
    ctx.put(me, progress(lines={"find": "계정 진행", "act": ""}))
    res = ctx.put(me, progress(at=3, lines={"find": "손님 진행", "act": ""}), source="guest").json()
    assert res["kept_existing"] is False
    assert res["record"]["progress"]["lines"]["find"] == "손님 진행"

    fresh = ctx.put(other, done(), source="guest").json()  # 기록이 없으면 그대로 저장, 마쳤으면 마침 기록도
    assert (fresh["kept_existing"], fresh["completion_recorded"]) == (False, True)
    assert fresh["record"]["finished_at"] is not None
    assert len(await ctx.logs(other.id)) == 1


@pytest.mark.asyncio
async def test_finish_records_mission_once_and_summary_true(ctx: Ctx):
    me = await ctx.user()
    me_id = me.id
    ctx.put(me, progress())
    assert ctx.client.get("/hoondok/me/summary").json()["today"]["meditate"] is False

    first = ctx.put(me, done()).json()
    assert first["completion_recorded"] is True
    finished_at = first["record"]["finished_at"]
    assert finished_at is not None
    assert ctx.put(me, done()).json()["completion_recorded"] is True  # 다시 보내도 409 없음
    assert len(await ctx.logs(me_id)) == 1
    summary = ctx.client.get("/hoondok/me/summary").json()
    assert summary["today"]["meditate"] is True

    # 다시 하기: finished=false 로 내려가도 마침 기록·처음 마친 시각은 남는다
    redo = ctx.put(me, progress(at=1, completed=[])).json()
    assert redo["record"]["progress"]["finished"] is False
    assert redo["record"]["finished_at"] == finished_at
    assert redo["completion_recorded"] is True
    assert len(await ctx.logs(me_id)) == 1
    # 다시 마쳐도 처음 마친 시각을 유지한다
    assert ctx.put(me, done()).json()["record"]["finished_at"] == finished_at


@pytest.mark.asyncio
async def test_existing_mission_log_from_complete_api_is_not_duplicated(ctx: Ctx):
    me = await ctx.user()
    me_id = me.id
    assert ctx.as_user(me).client.post("/hoondok/missions/meditate/complete", headers=XHR).status_code == 201
    res = ctx.put(me, progress()).json()  # 마치지 않은 진행이어도 오늘 마침 기록이 있으면 true
    assert res["completion_recorded"] is True
    assert ctx.put(me, done()).status_code == 200
    assert len(await ctx.logs(me_id)) == 1


@pytest.mark.asyncio
async def test_concurrent_completion_retries_without_error(ctx: Ctx, monkeypatch: pytest.MonkeyPatch):
    """마침 기록을 확인한 뒤 다른 요청이 먼저 남긴 경우 — unique 충돌을 되돌리고 다시 해 200, 기록은 1건."""
    me = await ctx.user()
    me_id = me.id  # 서비스가 같은 세션을 롤백하면 me 가 만료된다
    ctx.session.add(MissionLog(user_id=me_id, mission_date=TODAY, kind="meditate"))
    await ctx.session.commit()
    real = MissionLogRepository.kinds_on
    calls = {"n": 0}

    async def stale_first(self, user_id, mission_date):
        calls["n"] += 1
        return set() if calls["n"] == 1 else await real(self, user_id, mission_date)

    monkeypatch.setattr(MissionLogRepository, "kinds_on", stale_first)
    res = ctx.put(me, done())
    assert res.status_code == 200, res.text
    assert res.json()["completion_recorded"] is True and calls["n"] == 2
    assert len(await ctx.logs(me_id)) == 1 and len(await ctx.rows()) == 1


@pytest.mark.asyncio
async def test_account_delete_purges_only_own_records(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user("다른 사람")
    other_id = other.id
    ctx.put(me, done())
    ctx.put(other, progress())
    await IdentityService(UserRepository(ctx.session)).delete_account(
        me, purgers=[MeditationRecordRepository(ctx.session)]
    )
    assert [r.user_id for r in await ctx.rows()] == [other_id]


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "prog",
    [
        pytest.param({**done(), "prayed": False}, id="no-prayer"),
        pytest.param({**done(), "completed": [2, 3, 4], "skipped": [1]}, id="engrave-skipped"),
        pytest.param({**done(), "completed": [2, 3, 4]}, id="engrave-not-completed"),
    ],
)
async def test_finished_without_engrave_and_prayer_is_not_hoondok(ctx: Ctx, prog: dict):
    """D4: 훈독 = 새김(1단계, 건너뛰지 않음) + 기도. 그 밖의 마침은 기록만 저장하고 별(meditate 마침 기록)은 켜지 않는다."""
    me = await ctx.user()
    body = ctx.put(me, prog).json()
    assert body["completion_recorded"] is False
    assert body["record"]["finished_at"] is not None  # 기록 자체는 마친 것으로 남는다
    assert await ctx.logs(me.id) == []

    # 같은 날 새김·기도를 채워 다시 마치면 그때 기록한다
    again = ctx.put(me, done()).json()
    assert again["completion_recorded"] is True
    assert len(await ctx.logs(me.id)) == 1
