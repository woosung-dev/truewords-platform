"""지난 네 단계 훈독 (API-HD-095·096) — 본인·마친 기록만 · 쪽 넘김 · 하루 보기 404 · 글이 지워진 기록."""

import uuid
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_router import get_meditation_record_service
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import ContentRight, MissionLog, VolumeSection
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity

TODAY = date(2026, 12, 14)
URL = "/hoondok/me/meditate/records"
VOLUME = "천성경.pdf"
PARAGRAPH = "12 하나님은 참사랑의 주인이십니다. 사랑은 주는 데서 시작합니다. (천성경 1편)"
KEY = "사랑은 주는 데서 시작합니다."


def progress(**over) -> dict:
    base = {
        "v": 2,
        "at": 4,
        "short": False,
        "completed": [1, 2, 3, 4],
        "skipped": [],
        "choice": {"find": 1, "act": 3},
        "lines": {"find": "", "act": "점심에 어머니께 전화"},
        "prayed": True,
        "finished": True,
        "marks": ["0:0-17"],
    }
    return {**base, **over}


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

    async def content(self) -> uuid.UUID:
        content = AiDailyContent(
            volume=VOLUME,
            toc_slug="none",
            location_label="천성경 1편 1장",
            paragraph_from=12,
            paragraph_to=12,
            source_paragraphs=[PARAGRAPH],
            status="ready",
            model="test",
            quote_ok=True,
            draft={
                "key_sentence": KEY,
                "discover_options": ["주는 사랑", "받는 사랑", "기다림"],
                "apply_missions": ["a", "b", "c"],
            },
        )
        self.session.add(content)
        await self.session.commit()
        return content.id

    async def record(self, user: User, day: date, content_id: uuid.UUID, finished_hour: int | None = 9, **over) -> None:
        finished_at = (
            datetime(day.year, day.month, day.day, finished_hour, tzinfo=UTC) if finished_hour is not None else None
        )
        prog = progress(**over) if finished_at else progress(finished=False, at=2, completed=[1], **over)
        self.session.add(
            MeditationRecordRow(
                user_id=user.id, content_id=content_id, open_date=day, progress=prog, finished_at=finished_at
            )
        )
        await self.session.commit()

    def get(self, user: User | None, path: str = "", **params):
        self.viewer = user
        return self.client.get(URL + path, params=params)


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [
        User,
        UserIdentity,
        MissionLog,
        AiDailySchedule,
        AiDailyContent,
        ContentRight,
        VolumeSection,
        MeditationRecordRow,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(ContentRight(volume=VOLUME, status="allowed", scope_full_text=True, work_title="천성경"))
    await session.commit()
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_meditation_record_service] = lambda: MeditationRecordService(
        MeditationRecordRepository(session), MissionLogRepository(session), today_fn=lambda: TODAY
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_meditation_record_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_list_shows_only_my_finished_records_newest_first(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    cid = await ctx.content()
    await ctx.record(me, date(2026, 12, 10), cid)
    await ctx.record(
        me,
        date(2026, 12, 12),
        cid,
        choice={"find": None, "act": None},
        lines={"find": "", "act": ""},
        prayed=False,
        marks=[],
    )
    await ctx.record(me, date(2026, 12, 13), cid, finished_hour=None)  # 마치지 않음
    await ctx.record(other, date(2026, 12, 11), cid)

    assert ctx.get(None).status_code == 401
    res = ctx.get(me)
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["cache-control"]
    body = res.json()
    assert body == {
        "items": [
            {"open_date": "2026-12-12", "headline": KEY, "kinds": []},
            {"open_date": "2026-12-10", "headline": KEY, "kinds": ["underline", "note", "practice", "prayer"]},
        ],
        "next_before": None,
    }


@pytest.mark.asyncio
async def test_list_pages_with_before_and_limit(ctx: Ctx):
    me = await ctx.user()
    cid = await ctx.content()
    for d in (1, 2, 3, 4, 5):
        await ctx.record(me, date(2026, 12, d), cid)

    first = ctx.get(me, limit=2).json()
    assert [i["open_date"] for i in first["items"]] == ["2026-12-05", "2026-12-04"]
    assert first["next_before"] == "2026-12-04"
    second = ctx.get(me, limit=2, before=first["next_before"]).json()
    assert [i["open_date"] for i in second["items"]] == ["2026-12-03", "2026-12-02"]
    last = ctx.get(me, limit=2, before=second["next_before"]).json()
    assert ([i["open_date"] for i in last["items"]], last["next_before"]) == (["2026-12-01"], None)
    assert ctx.get(me, limit=61).status_code == 422
    assert ctx.get(me, limit=0).status_code == 422


@pytest.mark.asyncio
async def test_same_day_two_records_shows_later_finish(ctx: Ctx):
    me = await ctx.user()
    early, late = await ctx.content(), await ctx.content()
    day = date(2026, 12, 9)
    await ctx.record(me, day, late, finished_hour=11, prayed=False)
    await ctx.record(me, day, early, finished_hour=8)

    items = ctx.get(me).json()["items"]
    assert len(items) == 1 and "prayer" not in items[0]["kinds"]
    assert ctx.get(me, "/2026-12-09").json()["prayed"] is False


@pytest.mark.asyncio
async def test_deleted_content_still_listed_without_headline(ctx: Ctx):
    me = await ctx.user()
    await ctx.record(me, date(2026, 12, 8), uuid.uuid4())  # 글이 지워진 기록

    assert ctx.get(me).json()["items"] == [
        {"open_date": "2026-12-08", "headline": None, "kinds": ["practice", "prayer"]}
    ]
    day = ctx.get(me, "/2026-12-08").json()
    assert day == {
        "open_date": "2026-12-08",
        "headline": None,
        "source_label": None,
        "underlines": [],
        "choice_label": None,
        "note": None,
        "practice": "점심에 어머니께 전화",
        "practice_note": None,
        "prayed": True,
        "reread_href": None,
    }


@pytest.mark.asyncio
async def test_day_view(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    cid = await ctx.content()
    await ctx.record(me, date(2026, 12, 10), cid)
    await ctx.record(me, date(2026, 12, 11), cid, finished_hour=None)
    await ctx.record(other, date(2026, 12, 12), cid)

    res = ctx.get(me, "/2026-12-10")
    assert res.status_code == 200, res.text
    assert "no-store" in res.headers["cache-control"]
    body = res.json()
    assert (body["headline"], body["source_label"], body["choice_label"]) == (KEY, "천성경 1편 1장", "받는 사랑")
    assert body["underlines"] == ["하나님은 참사랑의 주인이십니다."]
    assert (body["note"], body["practice"], body["prayed"]) == (None, "점심에 어머니께 전화", True)

    for path in ("/2026-12-11", "/2026-12-12", "/2026-12-01"):  # 마치지 않음 · 남의 기록 · 없음
        assert ctx.get(me, path).status_code == 404
    assert ctx.get(None, "/2026-12-10").status_code == 401


@pytest.mark.asyncio
async def test_day_view_shows_lines_added_under_picked_options(ctx: Ctx):
    """보기를 고르고 그 아래 덧붙여 적은 글도 지난 훈독에 남는다. 마치지 않은 단계의 글은 보이지 않는다."""
    me = await ctx.user()
    cid = await ctx.content()
    added = {"find": " 나는 아직 받기만 했다 ", "act": "점심에 어머니께 전화"}
    await ctx.record(me, date(2026, 12, 10), cid, choice={"find": 1, "act": 0}, lines=added)
    await ctx.record(
        me, date(2026, 12, 11), cid, choice={"find": 1, "act": 0}, lines=added, completed=[1, 4], skipped=[2, 3]
    )

    body = ctx.get(me, "/2026-12-10").json()
    assert (body["choice_label"], body["note"]) == ("받는 사랑", "나는 아직 받기만 했다")
    assert (body["practice"], body["practice_note"]) == ("a", "점심에 어머니께 전화")

    skipped = ctx.get(me, "/2026-12-11").json()
    assert (skipped["note"], skipped["practice"], skipped["practice_note"]) == (None, None, None)
