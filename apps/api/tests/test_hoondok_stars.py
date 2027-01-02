"""별 기준(practice.stars) — 훈독과 말씀 읽기는 각각 인정하고 옛 read 기록은 전환일까지 센다.

별·이번 주·정성 일차·함께 읽기·관리자 오늘 지표·알림 대상이 모두 같은 조건을 쓴다(ENT-HD-040 hoondok_rule_cutovers).
"""

from __future__ import annotations

import importlib.util
import os
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from sqlalchemy import create_engine, inspect, text
from sqlalchemy import select as sa_select
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.models import JeongseongPeriod, MissionLog
from app.modules.hoondok.notify.push_sender import PushSenderRepository
from app.modules.hoondok.practice.repository import JeongseongRepository, MissionLogRepository
from app.modules.hoondok.practice.service import JeongseongService
from app.modules.hoondok.practice.stars import STAR_CUTOVER_KEY
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow
from app.modules.hoondok.stats.stats_repository import HoondokStatsRepository
from app.modules.identity.models import User

CUT = date(2026, 12, 17)  # 전환일 — 그날 하루는 옛 기준도 센다
BEFORE, AFTER = CUT - timedelta(days=1), CUT + timedelta(days=1)


@pytest.fixture
async def session():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[name]
                for name in ("users", "mission_logs", "jeongseong_periods", "hoondok_rule_cutovers")
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    try:
        yield session
    finally:
        await session.close()
        await engine.dispose()


async def _cutover(session: AsyncSession, since_on: date = CUT) -> None:
    session.add(RuleCutoverRow(key=STAR_CUTOVER_KEY, since_on=since_on))
    await session.commit()


async def _user(session: AsyncSession, *, deleted: bool = False) -> uuid.UUID:
    user = User(
        email=f"{uuid.uuid4().hex}@example.com",
        password_hash="x",
        display_name="식구",
        deleted_at=datetime(2026, 9, 1, tzinfo=UTC) if deleted else None,
    )
    session.add(user)
    await session.commit()
    return user.id


async def _log(session: AsyncSession, user_id: uuid.UUID, day: date, kind: str) -> None:
    await MissionLogRepository(session).create(MissionLog(user_id=user_id, mission_date=day, kind=kind))


# --- 한 사람의 별 날짜 --------------------------------------------------------------


@pytest.mark.asyncio
async def test_star_dates_follow_cutover(session: AsyncSession):
    await _cutover(session)
    me = await _user(session)
    for day, kind in [
        (BEFORE, "read"),  # 전환 전날 read — 센다
        (CUT, "study"),  # 전환 당일 study — 센다
        (AFTER, "read"),
        (AFTER, "study"),
        (AFTER + timedelta(days=1), "study"),
        (AFTER + timedelta(days=1), "meditate"),  # meditate 는 언제나 센다
        (AFTER + timedelta(days=2), "pray"),  # 기도만으로는 별이 아니다
    ]:
        await _log(session, me, day, kind)
    assert await MissionLogRepository(session).list_star_dates(me) == [BEFORE, CUT, AFTER, AFTER + timedelta(days=1)]


@pytest.mark.asyncio
async def test_without_cutover_row_old_rule_counts(session: AsyncSession):
    """전환 행이 없으면(마이그레이션 전 상태) 옛 기준 그대로 read·study 를 모두 센다."""
    me = await _user(session)
    await _log(session, me, AFTER, "read")
    await _log(session, me, AFTER + timedelta(days=1), "study")
    await _log(session, me, AFTER + timedelta(days=2), "meditate")
    assert len(await MissionLogRepository(session).list_star_dates(me)) == 3


@pytest.mark.asyncio
async def test_cutover_never_reduces_past_stars_or_jeongseong_days(session: AsyncSession):
    """전환 전 기록은 전환 뒤에도 그대로 — 별 날짜와 정성 일차가 줄지 않는다."""
    me = await _user(session)
    start = CUT - timedelta(days=4)
    for offset, kind in enumerate(["read", "study", "read", "meditate", "read"]):  # 전환일까지 5일
        await _log(session, me, start + timedelta(days=offset), kind)
    period = JeongseongPeriod(user_id=me, topic="감사", duration_days=7, started_on=start)
    session.add(period)
    await session.commit()

    repo = MissionLogRepository(session)
    service = JeongseongService(JeongseongRepository(session), repo, today_fn=lambda: CUT)
    before_dates = await repo.list_star_dates(me)
    before_days = (await service.get_current(me)).period
    assert before_days is not None

    await _cutover(session)
    after_dates = await repo.list_star_dates(me)
    after_days = (await service.get_current(me)).period
    assert after_days is not None
    assert after_dates == before_dates and len(after_dates) == 5
    assert after_days.progress.done_days == before_days.progress.done_days == 5

    # 말씀 읽기와 훈독은 같은 날에 한 번만 센다
    nxt = JeongseongService(JeongseongRepository(session), repo, today_fn=lambda: AFTER + timedelta(days=1))
    await _log(session, me, AFTER, "read")
    period_now = (await nxt.get_current(me)).period
    assert period_now is not None and period_now.progress.done_days == 5
    await _log(session, me, AFTER, "study")
    await _log(session, me, AFTER, "meditate")
    period_now = (await nxt.get_current(me)).period
    assert period_now is not None and period_now.progress.done_days == 6


# --- 여러 사람 집계: 함께 읽기·관리자 지표·알림 대상 ---------------------------------------


@pytest.mark.asyncio
async def test_counts_and_push_targets_use_same_rule(session: AsyncSession):
    await _cutover(session)
    read_only, studied, both, gone = (
        await _user(session),
        await _user(session),
        await _user(session),
        await _user(session, deleted=True),
    )
    await _log(session, read_only, AFTER, "read")
    await _log(session, studied, AFTER, "study")
    await _log(session, both, AFTER, "study")
    await _log(session, both, AFTER, "meditate")
    await _log(session, gone, AFTER, "meditate")
    for uid in (read_only, studied, both):
        await _log(session, uid, CUT, "read")  # 전환일 read 는 셋 다 센다

    repo = MissionLogRepository(session)
    assert await repo.count_star_users_on(AFTER) == 2  # 탈퇴·read 만 한 사람은 빠진다
    assert await repo.count_star_users_on(CUT) == 3
    assert await HoondokStatsRepository(session).read_users_on(AFTER) == 2

    done = await PushSenderRepository(session).users_done_today(AFTER, [read_only, studied, both])
    assert done == {studied, both}  # read 만 한 사람에게는 다음 날 알림이 간다


# --- 마이그레이션 ---------------------------------------------------------------------

MIGRATION = Path(__file__).parents[1] / "alembic/versions/zw3f4a5b6c7d_add_hoondok_rule_cutovers.py"


def load_migration(now: datetime):
    spec = importlib.util.spec_from_file_location("rule_cutover_migration", MIGRATION)
    assert spec and spec.loader
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    class FixedNow(datetime):
        @classmethod
        def now(cls, tz=None):  # pyright: ignore[reportIncompatibleMethodOverride]
            return now.astimezone(tz)

    migration.datetime = FixedNow  # pyright: ignore[reportAttributeAccessIssue]
    return migration


def _upgrade_read_downgrade(connection, now: datetime) -> tuple[list[tuple], bool]:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    migration = load_migration(now)
    with Operations.context(MigrationContext.configure(connection)):
        migration.upgrade()
        table = SQLModel.metadata.tables["hoondok_rule_cutovers"]
        rows = [tuple(r) for r in connection.execute(sa_select(table.c.key, table.c.since_on)).all()]
        migration.downgrade()
    return rows, inspect(connection).has_table("hoondok_rule_cutovers")


@pytest.mark.parametrize(
    ("now", "since_on"),
    [
        pytest.param(datetime(2026, 12, 17, 19, 59, tzinfo=UTC), date(2026, 12, 17), id="kst-04:59-is-yesterday"),
        pytest.param(datetime(2026, 12, 17, 20, 0, tzinfo=UTC), date(2026, 12, 18), id="kst-05:00-is-today"),
    ],
)
def test_migration_records_kst_service_day_and_downgrades(tmp_path, now: datetime, since_on: date):
    engine = create_engine(f"sqlite:///{tmp_path}/cutover.db")
    with engine.begin() as connection:
        rows, exists = _upgrade_read_downgrade(connection, now)
    engine.dispose()
    assert rows == [(STAR_CUTOVER_KEY, since_on)]
    assert exists is False


CUTOVER_PG_URL = os.environ.get("CUTOVER_MIGRATION_TEST_DATABASE_URL")


@pytest.mark.skipif(not CUTOVER_PG_URL, reason="격리 PostgreSQL 명시 URL 필요")
@pytest.mark.asyncio
async def test_migration_on_postgres():
    """격리 PG 의 임시 스키마에서 업·다운을 돌린다(끝나면 스키마째 지운다)."""
    assert CUTOVER_PG_URL and CUTOVER_PG_URL.startswith("postgresql+asyncpg://")
    engine = create_async_engine(CUTOVER_PG_URL)
    schema = f"cutover_{uuid.uuid4().hex[:12]}"

    def run(connection) -> tuple[list[tuple], bool]:
        connection.execute(text(f"SET search_path TO {schema}"))
        return _upgrade_read_downgrade(connection, datetime(2026, 12, 17, 20, 0, tzinfo=UTC))

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f"CREATE SCHEMA {schema}"))
            rows, exists = await conn.run_sync(run)
        assert rows == [(STAR_CUTOVER_KEY, date(2026, 12, 18))]
        assert exists is False
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()
