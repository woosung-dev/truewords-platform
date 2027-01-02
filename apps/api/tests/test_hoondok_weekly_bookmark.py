"""이번 주 책갈피 (API-HD-134~137, ENT-HD-039, DEC-PWA-035) — 일요일 시작 주 경계·넣기 멱등·꽂기·월요일 자동 꽂힘·엮인 줄·
지난 주들·계정 삭제·card_receipts 이관."""

import importlib.util
import os
import uuid
from datetime import UTC, date, datetime, timedelta
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select as sa_select
from sqlalchemy import text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import KST, today_kst, week_start
from app.main import app
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.dependencies import get_weekly_bookmark_service
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.meditate_record.record_text import marked_texts
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import (
    CardReceipt,
    ContentRight,
    JeongseongPeriod,
    MissionLog,
    OfficialJeongseong,
    VolumeSection,
    WordCard,
)
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow
from app.modules.hoondok.weekly.weekly_repository import WeeklyBookmarkRepository
from app.modules.hoondok.weekly.weekly_schemas import WeeklyBookmarkPick
from app.modules.hoondok.weekly.weekly_service import WeeklyBookmarkService, auto_pinned
from app.modules.hoondok.weekly_bookmark_models import WeeklyBookmarkRow
from app.modules.identity.dependencies import COOKIE_NAME, get_identity_repository
from app.modules.identity.models import User
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/weekly-bookmark"
TODAY = date(2026, 12, 17)  # 목요일 — 이번 주 12-13(일)~12-19(토), 지난주 12-06~12-12
THIS, LAST = date(2026, 12, 13), date(2026, 12, 6)
VOLUME = "천성경.pdf"
PARAGRAPH = "12 하나님은 참사랑의 주인이십니다. 사랑은 주는 데서 시작합니다. (천성경 1편)"


def kst(*args: int) -> datetime:
    return datetime(*args, tzinfo=KST)


# --- 단위: 일요일 시작 주 경계 (KST 05시) -------------------------------------


@pytest.mark.parametrize(
    ("now", "start"),
    [
        (kst(2026, 12, 19, 4, 59), THIS),  # 토 04:59 — 서비스 하루는 금
        (kst(2026, 12, 19, 5, 0), THIS),  # 토 05:00 — 그 주 마지막 날
        (kst(2026, 12, 20, 4, 59), THIS),  # 일 04:59 — 아직 토요일 밤
        (kst(2026, 12, 20, 5, 0), date(2026, 12, 20)),  # 일 05:00 — 새 주
        (kst(2026, 12, 21, 4, 59), date(2026, 12, 20)),
        (kst(2026, 12, 21, 5, 0), date(2026, 12, 20)),
    ],
)
def test_week_starts_sunday_at_five(now: datetime, start: date):
    assert week_start(today_kst(now)) == start


def test_last_week_auto_pins_from_monday_five():
    # 지난주(12-13 주)는 다음 주 월요일 05시부터 꽂힌 것으로 본다(QB). 주일 내내는 아직 꽂히지 않았다.
    assert not auto_pinned(THIS, today_kst(kst(2026, 12, 20, 5, 0)))
    assert not auto_pinned(THIS, today_kst(kst(2026, 12, 21, 4, 59)))
    assert auto_pinned(THIS, today_kst(kst(2026, 12, 21, 5, 0)))


# --- 통합: 라우터 ------------------------------------------------------------


def card(n: int, status: str = "active") -> WordCard:
    return WordCard(
        id=uuid.UUID(int=n),
        text=f"말씀 {n}",
        volume=VOLUME,
        chunk_id=f"chunk-{n}",
        chunk_index=n,
        work_title="천성경",
        source_label=f"천성경 p.{n}",
        status=status,
        created_at=datetime(2026, 9, 1, tzinfo=UTC) + timedelta(minutes=n),
    )


def progress(marks: list[str]) -> dict:
    return {
        "v": 2,
        "at": 4,
        "short": False,
        "completed": [1, 2, 3, 4],
        "skipped": [],
        "choice": {"find": 1, "act": 3},
        "lines": {"find": "", "act": ""},
        "prayed": True,
        "finished": True,
        "marks": marks,
    }


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.today = TODAY

    async def add(self, *rows: SQLModel) -> None:
        self.session.add_all(rows)
        await self.session.commit()

    async def login(self) -> User:
        user = await UserRepository(self.session).create(
            User(email=f"{uuid.uuid4().hex}@example.com", display_name="식구")
        )
        self.client.cookies.set(COOKIE_NAME, IdentityService.issue_token(user))
        return user

    async def content(self, volume: str = VOLUME) -> uuid.UUID:
        row = AiDailyContent(
            volume=volume,
            toc_slug="none",
            location_label="천성경 1편 1장",
            paragraph_from=12,
            paragraph_to=12,
            source_paragraphs=[PARAGRAPH],
            status="ready",
            model="test",
            quote_ok=True,
            draft={"key_sentence": "사랑은 주는 데서 시작합니다."},
        )
        await self.add(row)
        return row.id

    async def record(
        self, user: User, day: date, content_id: uuid.UUID, *, sentence: str | None = None, marks=()
    ) -> None:
        await self.add(
            MeditationRecordRow(
                user_id=user.id,
                content_id=content_id,
                open_date=day,
                progress=progress(list(marks)),
                card_sentence=sentence,
                finished_at=datetime(day.year, day.month, day.day, 9, tzinfo=UTC),
            )
        )

    async def week(self, user: User, start: date, n: int, pinned_at: datetime | None = None) -> None:
        await self.add(
            WeeklyBookmarkRow(
                user_id=user.id, week_start=start, card_id=uuid.UUID(int=n), basis="legacy", pinned_at=pinned_at
            )
        )

    def get(self):
        return self.client.get(URL)

    def put(self, n: int, basis: str = "general", headers=XHR):
        return self.client.put(URL, json={"card_id": str(uuid.UUID(int=n)), "basis": basis}, headers=headers)

    def pin(self, headers=XHR):
        return self.client.post(URL + "/pin", headers=headers)

    def open(self, headers=XHR):
        return self.client.post(URL + "/open", headers=headers)


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [
        User, WordCard, CardReceipt, ContentRight, MissionLog, AiDailySchedule, AiDailyContent, VolumeSection,
        MeditationRecordRow, WeeklyBookmarkRow, RuleCutoverRow, OfficialJeongseong, JeongseongPeriod,
    ]  # fmt: skip
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(ContentRight(volume=VOLUME, status="allowed", scope_full_text=True, work_title="천성경"))
    session.add_all([card(n) for n in (1, 2, 3)] + [card(9, status="retired")])
    await session.commit()
    c = Ctx(TestClient(app), session)

    def service() -> WeeklyBookmarkService:
        today_fn = lambda: c.today
        missions = MissionLogRepository(session)
        records = MeditationRecordService(MeditationRecordRepository(session), missions, today_fn)
        return WeeklyBookmarkService(
            WeeklyBookmarkRepository(session),
            CardService(CardRepository(session), today_fn),
            records,
            missions,
            today_fn,
        )

    app.dependency_overrides[get_weekly_bookmark_service] = service
    app.dependency_overrides[get_identity_repository] = lambda: UserRepository(session)
    try:
        yield c
    finally:
        for p in (get_weekly_bookmark_service, get_identity_repository):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_requires_login_and_csrf(ctx: Ctx):
    assert ctx.get().status_code == 401
    assert ctx.put(1).status_code in (401, 403)
    await ctx.login()
    assert ctx.put(1, headers={}).status_code == 403
    assert ctx.pin(headers={}).status_code == 403
    assert ctx.open(headers={}).status_code == 403
    assert ctx.client.get(URL + "s").status_code == 200


@pytest.mark.asyncio
async def test_empty_weeks(ctx: Ctx):
    await ctx.login()
    body = ctx.get().json()
    empty = {
        "card": None,
        "basis": None,
        "opened": False,
        "pinned": False,
        "pinned_on": None,
        "lines": [],
        "star_dates": [],
    }
    assert body == {
        "today": TODAY.isoformat(),
        "this_week": {"week_start": THIS.isoformat(), **empty},
        "last_week": {"week_start": LAST.isoformat(), **empty},
        "last_week_topics": [],
        "has_pinned_week": False,
    }


@pytest.mark.asyncio
async def test_put_inserts_once_and_records_receipt(ctx: Ctx):
    user = await ctx.login()
    first = ctx.put(1, "jeongseong")
    assert first.status_code == 200, first.text
    week = first.json()["this_week"]
    assert (week["card"]["id"], week["basis"], week["pinned"]) == (str(uuid.UUID(int=1)), "jeongseong", False)

    # 같은 주에 다른 카드를 넣어도 처음 카드가 남는다(멱등)
    again = ctx.put(2, "woven").json()["this_week"]
    assert (again["card"]["id"], again["basis"]) == (str(uuid.UUID(int=1)), "jeongseong")
    rows = (await ctx.session.execute(select(WeeklyBookmarkRow))).scalars().all()
    assert [(r.week_start, r.card_id) for r in rows] == [(THIS, uuid.UUID(int=1))]
    receipts = (await ctx.session.execute(select(CardReceipt).where(CardReceipt.user_id == user.id))).scalars().all()
    assert [(r.card_id, r.received_on) for r in receipts] == [(uuid.UUID(int=1), TODAY)]

    # 다음 주에는 새로 넣는다
    ctx.today = TODAY + timedelta(days=3)  # 12-20 일요일
    nxt = ctx.put(2, "general").json()
    assert nxt["this_week"]["card"]["id"] == str(uuid.UUID(int=2))
    assert nxt["last_week"]["card"]["id"] == str(uuid.UUID(int=1)) and nxt["last_week"]["pinned"] is False


@pytest.mark.asyncio
async def test_open_is_separate_from_put_and_lasts_the_week(ctx: Ctx):
    """카드를 넣기만 하면 아직 봉투다. 열면 그 주 내내 열린 채고, 다음 주 카드는 새 봉투다."""
    user = await ctx.login()
    assert ctx.open().status_code == 404  # 이번 주 카드가 없다
    assert ctx.put(1).json()["this_week"]["opened"] is False
    assert ctx.open().json()["this_week"]["opened"] is True

    row = (
        await ctx.session.execute(select(WeeklyBookmarkRow).where(WeeklyBookmarkRow.user_id == user.id))
    ).scalar_one()
    first = row.opened_at
    ctx.today = THIS + timedelta(days=6)  # 토요일
    assert ctx.get().json()["this_week"]["opened"] is True
    assert ctx.open().status_code == 200
    await ctx.session.refresh(row)
    assert row.opened_at == first  # 처음 연 시각 그대로

    ctx.today = THIS + timedelta(days=7)  # 다음 주일 — 같은 카드가 다시 와도 새 봉투
    nxt = ctx.put(1).json()
    assert nxt["this_week"]["opened"] is False and nxt["last_week"]["opened"] is True


@pytest.mark.asyncio
async def test_put_card_already_received_in_earlier_week(ctx: Ctx):
    """예전에 받은 카드(card_receipts unique (사용자, 카드))를 이번 주 장으로 다시 넣어도 받은 기록은 한 줄이다."""
    user = await ctx.login()
    await ctx.add(CardReceipt(user_id=user.id, card_id=uuid.UUID(int=1), received_on=LAST))
    await ctx.week(user, LAST, 1)
    res = ctx.put(1)
    assert res.status_code == 200, res.text
    assert res.json()["this_week"]["card"]["id"] == str(uuid.UUID(int=1))
    receipts = (await ctx.session.execute(select(CardReceipt).where(CardReceipt.user_id == user.id))).scalars().all()
    assert [(r.card_id, r.received_on) for r in receipts] == [(uuid.UUID(int=1), LAST)]  # 처음 받은 날 그대로


@pytest.mark.asyncio
async def test_put_concurrent_insert_returns_existing_row(ctx: Ctx):
    """조회와 저장 사이에 같은 사용자의 다른 요청이 먼저 넣었으면(unique 충돌) 그 행을 돌려주고 받은 기록은 늘리지 않는다."""
    user = await ctx.login()
    today_fn = lambda: ctx.today
    missions = MissionLogRepository(ctx.session)
    repo = WeeklyBookmarkRepository(ctx.session)
    service = WeeklyBookmarkService(
        repo,
        CardService(CardRepository(ctx.session), today_fn),
        MeditationRecordService(MeditationRecordRepository(ctx.session), missions, today_fn),
        missions,
        today_fn,
    )
    real_weeks, calls = repo.weeks, 0

    async def weeks_then_race(user_id, starts):
        nonlocal calls
        calls += 1
        if calls == 1:  # 첫 조회는 비어 있고, 그 직후 다른 요청이 넣는다
            await ctx.week(user, THIS, 1)
            return {}
        return await real_weeks(user_id, starts)

    repo.weeks = weeks_then_race  # pyright: ignore[reportAttributeAccessIssue]
    body = await service.pick(user.id, WeeklyBookmarkPick(card_id=uuid.UUID(int=2), basis="general"))
    assert body.this_week.card is not None and body.this_week.card.id == uuid.UUID(int=1)
    rows = (await ctx.session.execute(select(WeeklyBookmarkRow))).scalars().all()
    assert [(r.week_start, r.card_id) for r in rows] == [(THIS, uuid.UUID(int=1))]
    assert (await ctx.session.execute(select(CardReceipt))).scalars().all() == []


@pytest.mark.asyncio
async def test_put_rejects_legacy_and_hidden_cards(ctx: Ctx):
    await ctx.login()
    assert ctx.put(1, "legacy").status_code == 422
    assert ctx.put(9).status_code == 404  # 내려간 카드
    assert ctx.put(99).status_code == 404  # 없는 카드
    assert ctx.get().json()["this_week"]["card"] is None


@pytest.mark.asyncio
async def test_pin_last_week_is_idempotent(ctx: Ctx):
    user = await ctx.login()
    assert ctx.pin().status_code == 404  # 지난주 책갈피가 없다
    await ctx.week(user, LAST, 1)
    ctx.today = THIS  # 주일 — 아직 자동으로 꽂히지 않았다
    before = ctx.get().json()
    assert before["last_week"]["pinned"] is False and before["has_pinned_week"] is False

    pinned = ctx.pin()
    assert pinned.status_code == 200, pinned.text
    assert pinned.json()["last_week"]["pinned"] is True and pinned.json()["has_pinned_week"] is True
    row = (await ctx.session.execute(select(WeeklyBookmarkRow))).scalars().one()
    first_pinned_at = row.pinned_at
    assert first_pinned_at is not None
    ctx.pin()
    await ctx.session.refresh(row)
    assert row.pinned_at == first_pinned_at  # 처음 누른 시각 유지


@pytest.mark.asyncio
async def test_last_week_auto_pins_on_monday(ctx: Ctx):
    user = await ctx.login()
    await ctx.week(user, LAST, 1)
    ctx.today = THIS  # 일요일
    assert ctx.get().json()["last_week"]["pinned"] is False
    ctx.today = THIS + timedelta(days=1)  # 월요일
    body = ctx.get().json()
    assert body["last_week"]["pinned"] is True and body["has_pinned_week"] is True
    assert body["last_week"]["pinned_on"] == "2026-12-14"  # 꽂힌 날 = 다음 주 월요일
    assert (
        await ctx.session.execute(select(WeeklyBookmarkRow))
    ).scalars().one().pinned_at is None  # 저장하지 않고 계산


@pytest.mark.asyncio
async def test_pin_after_auto_pin_keeps_monday(ctx: Ctx):
    """월요일에 이미 자동으로 꽂힌 주를 뒤늦게 눌러도 꽂힌 날이 누른 날로 바뀌지 않는다."""
    user = await ctx.login()
    await ctx.week(user, LAST, 1)
    ctx.today = THIS + timedelta(days=3)  # 수요일 — 지난주는 월요일(12-14)에 자동으로 꽂혔다
    pinned = ctx.pin()
    assert pinned.status_code == 200, pinned.text
    assert (pinned.json()["last_week"]["pinned"], pinned.json()["last_week"]["pinned_on"]) == (True, "2026-12-14")
    assert (await ctx.session.execute(select(WeeklyBookmarkRow))).scalars().one().pinned_at is None


@pytest.mark.asyncio
async def test_pinned_on_is_service_day_of_pin(ctx: Ctx):
    user = await ctx.login()
    await ctx.week(user, LAST, 1, pinned_at=kst(2026, 12, 14, 4, 30))  # 월 04:30 KST — 서비스 하루는 주일(12-13)
    await ctx.week(user, THIS, 2)
    body = ctx.get().json()
    assert (body["last_week"]["pinned"], body["last_week"]["pinned_on"]) == (True, "2026-12-13")
    assert (body["this_week"]["pinned"], body["this_week"]["pinned_on"]) == (False, None)
    page = ctx.client.get(URL + "s").json()
    assert [(i["week_start"], i["pinned_on"]) for i in page["items"]] == [("2026-12-06", "2026-12-13")]


@pytest.mark.asyncio
async def test_has_pinned_week_ignores_hidden_cards(ctx: Ctx):
    """정원 "지난 주들"에 보이지 않는 주(지금 공개되지 않은 카드)는 꽂아 둔 주로 세지 않는다."""
    user = await ctx.login()
    await ctx.week(user, date(2026, 11, 15), 9)  # 내려간 카드
    body = ctx.get().json()
    assert body["has_pinned_week"] is False
    assert ctx.client.get(URL + "s").json()["items"] == []


@pytest.mark.asyncio
async def test_woven_lines_and_stars(ctx: Ctx):
    user = await ctx.login()
    cid = await ctx.content()
    locked = await ctx.content(volume="권리없음.pdf")
    await ctx.record(user, date(2026, 12, 12), cid, sentence="토요일에 남긴 문장")  # 지난주 토
    await ctx.record(user, date(2026, 12, 13), cid, sentence="주일에 남긴 문장")  # 이번 주 첫날
    await ctx.record(user, date(2026, 12, 14), cid, marks=["0:0-17"])  # 문장 없음 → 첫 밑줄
    await ctx.record(user, date(2026, 12, 15), cid)  # 문장·밑줄 없음 → 별만
    await ctx.record(user, date(2026, 12, 16), locked, sentence="권리 없는 글")  # 원문 권리 없음 → 빠진다
    await ctx.add(
        MissionLog(user_id=user.id, mission_date=date(2026, 12, 15), kind="meditate"),
        MissionLog(user_id=user.id, mission_date=date(2026, 12, 16), kind="pray"),  # 기도는 별이 아니다
        MissionLog(user_id=user.id, mission_date=date(2026, 12, 12), kind="read"),
    )
    body = ctx.get().json()
    first_mark = marked_texts([PARAGRAPH], ["0:0-17"])[0]
    assert body["this_week"]["lines"] == [
        {"open_date": "2026-12-13", "text": "주일에 남긴 문장", "work_title": "천성경"},
        {"open_date": "2026-12-14", "text": first_mark, "work_title": "천성경"},
    ]
    assert body["this_week"]["star_dates"] == ["2026-12-15"]
    assert body["last_week"]["lines"] == [
        {"open_date": "2026-12-12", "text": "토요일에 남긴 문장", "work_title": "천성경"}
    ]
    assert body["last_week"]["star_dates"] == ["2026-12-12"]


@pytest.mark.asyncio
async def test_last_week_topics_prefer_schedule_then_jeongseong(ctx: Ctx):
    """QD — 지난주 엮인 날의 편성 주제, 주제가 없는 날은 그날 진행 중이던 정성 주제(태그만). 날짜순·중복 없이."""
    user = await ctx.login()
    cid = await ctx.content()
    await ctx.add(
        AiDailySchedule(day=date(2026, 12, 8), content_id=cid, topic="기쁨"),
        AiDailySchedule(day=date(2026, 12, 9), content_id=cid),  # 주제 없음 → 정성 주제
        JeongseongPeriod(user_id=user.id, topic="감사 · 가정", duration_days=21, started_on=date(2026, 12, 7)),
        JeongseongPeriod(  # 12-08 에 그만둠 → 12-09 에는 없다
            user_id=user.id,
            topic="희망",
            duration_days=21,
            started_on=date(2026, 12, 1),
            status="abandoned",
            ended_at=datetime(2026, 12, 8, 3, tzinfo=UTC),
        ),
    )
    for day in (date(2026, 12, 8), date(2026, 12, 9), date(2026, 12, 10)):
        await ctx.record(user, day, cid, sentence=f"{day} 문장")
    await ctx.record(user, date(2026, 12, 14), cid, sentence="이번 주")  # 이번 주는 세지 않는다

    assert ctx.get().json()["last_week_topics"] == ["기쁨", "감사", "가정"]


@pytest.mark.asyncio
async def test_history_pages_pinned_weeks(ctx: Ctx):
    user = await ctx.login()
    other = User(email="other@example.com", display_name="남")
    await ctx.add(other)
    await ctx.week(user, date(2026, 11, 15), 9)  # 내려간 카드 — 빠진다
    await ctx.week(user, date(2026, 11, 22), 1)
    await ctx.week(user, date(2026, 11, 29), 2)
    await ctx.week(user, LAST, 3)
    await ctx.week(user, THIS, 1)  # 이번 주는 정원에 없다
    await ctx.week(other, date(2026, 11, 29), 1)

    ctx.today = THIS  # 주일 — 지난주(12-06)는 아직 꽂히지 않았다
    page = ctx.client.get(URL + "s", params={"limit": 2}).json()
    assert [i["week_start"] for i in page["items"]] == ["2026-11-29", "2026-11-22"]
    assert page["next_before"] is None

    ctx.today = TODAY
    page = ctx.client.get(URL + "s", params={"limit": 2}).json()
    assert [i["week_start"] for i in page["items"]] == ["2026-12-06", "2026-11-29"]
    assert all(i["pinned"] for i in page["items"])
    assert page["next_before"] == "2026-11-29"
    rest = ctx.client.get(URL + "s", params={"limit": 2, "before": page["next_before"]}).json()
    assert [i["week_start"] for i in rest["items"]] == ["2026-11-22"] and rest["next_before"] is None
    assert ctx.client.get(URL + "s", params={"limit": 31}).status_code == 422


@pytest.mark.asyncio
async def test_purger_deletes_only_that_user(ctx: Ctx):
    user = await ctx.login()
    other = User(email="other@example.com", display_name="남")
    await ctx.add(other)
    await ctx.week(user, LAST, 1)
    await ctx.week(other, LAST, 1)
    await WeeklyBookmarkRepository(ctx.session).delete_for_user(user.id)
    await ctx.session.commit()
    rows = (await ctx.session.execute(select(WeeklyBookmarkRow))).scalars().all()
    assert [r.user_id for r in rows] == [other.id]


# --- card_receipts 이관 마이그레이션 ---------------------------------------------

MIGRATION = Path(__file__).parents[1] / "alembic/versions/zv2e3f4a5b6c_add_hoondok_weekly_bookmarks.py"
NOW = datetime(2026, 12, 20, 1, 0, tzinfo=UTC)  # 일 10:00 KST — 이번 주 12-20, 지난주(12-13)의 월요일 05시는 아직


def load_migration(now: datetime):
    spec = importlib.util.spec_from_file_location("weekly_migration", MIGRATION)
    assert spec and spec.loader
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    class FixedNow(datetime):
        @classmethod
        def now(cls, tz=None):  # pyright: ignore[reportIncompatibleMethodOverride]
            return now.astimezone(tz)

    migration.datetime = FixedNow  # pyright: ignore[reportAttributeAccessIssue]
    return migration


def migrate_and_read(connection, user_a: uuid.UUID, user_b: uuid.UUID) -> list[tuple]:
    """받은 기록 → 사용자·주별 첫 카드. 이어서 이관된 행을 (사용자, 주, 카드, basis, pinned_at) 으로 읽는다."""
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    receipts = [
        (user_a, 2, date(2026, 12, 3)),  # 11-29 주 — 같은 주 두 번째
        (user_a, 1, date(2026, 11, 29)),  # 11-29 주 일요일 — 그 주 처음
        (user_a, 3, date(2026, 12, 13)),  # 12-13 주(지난주) — 월요일이 아직 안 왔다
        (user_a, 4, date(2026, 12, 20)),  # 이번 주
        (user_b, 1, date(2026, 12, 5)),  # 토요일 — 11-29 주
    ]
    connection.execute(
        SQLModel.metadata.tables["card_receipts"].insert(),
        [{"id": uuid.uuid4(), "user_id": u, "card_id": uuid.UUID(int=n), "received_on": d} for u, n, d in receipts],
    )
    with Operations.context(MigrationContext.configure(connection)):
        load_migration(NOW).upgrade()
    table = SQLModel.metadata.tables["hoondok_weekly_bookmarks"]
    rows = connection.execute(
        sa_select(table.c.user_id, table.c.week_start, table.c.card_id, table.c.basis, table.c.pinned_at).order_by(
            table.c.user_id == user_b, table.c.week_start
        )
    ).all()
    return [tuple(r) for r in rows]


def expected(user_a: uuid.UUID, user_b: uuid.UUID) -> list[tuple]:
    pinned_1129 = datetime(2026, 12, 6, 20, 0, tzinfo=UTC)  # 12-07 월 05:00 KST
    return [
        (user_a, date(2026, 11, 29), uuid.UUID(int=1), "legacy", pinned_1129),
        (user_a, date(2026, 12, 13), uuid.UUID(int=3), "legacy", None),
        (user_a, date(2026, 12, 20), uuid.UUID(int=4), "legacy", None),
        (user_b, date(2026, 11, 29), uuid.UUID(int=1), "legacy", pinned_1129),
    ]


def _aware(rows: list[tuple]) -> list[tuple]:
    # sqlite 는 시간대를 저장하지 않는다 — UTC 로 맞춰 비교한다
    return [(*r[:4], r[4].replace(tzinfo=UTC) if r[4] is not None and r[4].tzinfo is None else r[4]) for r in rows]


def test_migration_moves_first_receipt_per_week(tmp_path):
    from sqlalchemy import create_engine

    engine = create_engine(f"sqlite:///{tmp_path}/migration.db")
    SQLModel.metadata.create_all(engine, tables=[SQLModel.metadata.tables["card_receipts"]])
    user_a, user_b = uuid.UUID(int=100), uuid.UUID(int=200)
    with engine.begin() as connection:
        rows = migrate_and_read(connection, user_a, user_b)
    engine.dispose()
    assert _aware(rows) == expected(user_a, user_b)


WEEKLY_PG_URL = os.environ.get("WEEKLY_MIGRATION_TEST_DATABASE_URL")


@pytest.mark.skipif(not WEEKLY_PG_URL, reason="격리 PostgreSQL 명시 URL 필요")
@pytest.mark.asyncio
async def test_migration_on_postgres():
    """격리 PG 에서 임시 스키마에 users·word_cards·card_receipts 를 만들고 이관을 돌린다(끝나면 스키마째 지운다)."""
    assert WEEKLY_PG_URL and WEEKLY_PG_URL.startswith("postgresql+asyncpg://")
    engine = create_async_engine(WEEKLY_PG_URL)
    schema = f"weekly_{uuid.uuid4().hex[:12]}"
    users = [User(id=uuid.uuid4(), email=f"{uuid.uuid4().hex}@example.com", display_name="이관") for _ in range(2)]

    def run(connection) -> list[tuple]:
        connection.execute(text(f"SET search_path TO {schema}"))
        SQLModel.metadata.create_all(
            connection, tables=[SQLModel.metadata.tables[t] for t in ("users", "word_cards", "card_receipts")]
        )
        from sqlmodel import Session

        with Session(bind=connection) as session:
            session.add_all([*users, *(card(n) for n in (1, 2, 3, 4))])
            session.flush()
        return migrate_and_read(connection, users[0].id, users[1].id)

    try:
        async with engine.begin() as conn:
            await conn.execute(text(f"CREATE SCHEMA {schema}"))
            rows = await conn.run_sync(run)
        assert rows == expected(users[0].id, users[1].id)
    finally:
        async with engine.begin() as conn:
            await conn.execute(text(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()
