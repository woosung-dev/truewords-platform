"""한 줄 기록 (API-HD-113~117·146·147) — 로그인·CSRF · daily 멱등·빈 글 삭제·서버 우선 올리기 · pray 누적·재전송 한 건 ·
날짜·길이 거절 · 남의 한 줄 조회·삭제 불가 · 목록 쪽 나누기 · 계정 삭제 · 묵상 답 덮어쓰기·좁혀 읽기 · 묵상 마이그레이션."""

import importlib.util
import os
import uuid
from datetime import UTC, date, datetime
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, insert, inspect, select
from sqlalchemy import text as sql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.dependencies import get_note_service
from app.modules.hoondok.note_models import HoondokNote
from app.modules.hoondok.notes.notes_repository import NoteRepository
from app.modules.hoondok.notes.notes_schemas import MeditateNoteInput
from app.modules.hoondok.notes.notes_service import NoteService
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity

TODAY = date(2026, 12, 15)
URL = "/hoondok/me/notes"
XHR = {"X-Requested-With": "XMLHttpRequest"}


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None
        self.today = TODAY

    async def user(self) -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name="나")
        self.session.add(user)
        await self.session.commit()
        return user

    def daily(self, user: User | None, day: str, text: str, keep: bool = False):
        self.viewer = user
        return self.client.put(f"{URL}/daily/{day}", json={"text": text, "keep_existing": keep}, headers=XHR)

    def pray(self, user: User | None, text: str, note_id: uuid.UUID | None = None, day: str = "2026-12-15", card=None):
        self.viewer = user
        body = {"id": str(note_id or uuid.uuid4()), "note_date": day, "text": text, "card_id": card}
        return self.client.post(f"{URL}/pray", json=body, headers=XHR)

    def meditate(
        self,
        user: User | None,
        summary: uuid.UUID,
        q: int,
        text: str,
        volume: str = "천성경",
        position: int | None = 3,
    ):
        self.viewer = user
        body = {
            "summary_id": str(summary),
            "question_index": q,
            "question": f"질문 {q}",
            "volume": volume,
            "section_position": position,
            "text": text,
        }
        return self.client.put(f"{URL}/meditate", json=body, headers=XHR)

    def get(self, user: User | None, path: str):
        self.viewer = user
        return self.client.get(URL + path)

    def delete(self, user: User | None, note_id: str):
        self.viewer = user
        return self.client.delete(f"{URL}/{note_id}", headers=XHR)


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, UserIdentity, HoondokNote]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_note_service] = lambda: NoteService(NoteRepository(session), lambda: c.today)
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_note_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_401_without_login(ctx: Ctx):
    assert ctx.daily(None, "2026-12-15", "한 줄").status_code == 401
    assert ctx.get(None, "/daily").status_code == 401
    assert ctx.pray(None, "한 줄").status_code == 401
    assert ctx.get(None, "/pray").status_code == 401
    assert ctx.delete(None, str(uuid.uuid4())).status_code == 401
    assert ctx.meditate(None, uuid.uuid4(), 0, "답").status_code == 401
    assert ctx.get(None, "/meditate").status_code == 401


@pytest.mark.asyncio
async def test_writes_require_csrf_header(ctx: Ctx):
    ctx.viewer = await ctx.user()
    assert ctx.client.put(f"{URL}/daily/2026-12-15", json={"text": "한 줄"}).status_code == 403
    body = {"id": str(uuid.uuid4()), "note_date": "2026-12-15", "text": "한 줄"}
    assert ctx.client.post(f"{URL}/pray", json=body).status_code == 403
    assert ctx.client.delete(f"{URL}/{uuid.uuid4()}").status_code == 403
    body = {
        "summary_id": str(uuid.uuid4()),
        "question_index": 0,
        "question": "질문",
        "volume": "천성경",
        "text": "답",
    }
    assert ctx.client.put(f"{URL}/meditate", json=body).status_code == 403


@pytest.mark.asyncio
async def test_daily_put_is_idempotent_and_empty_deletes(ctx: Ctx):
    me = await ctx.user()
    first = ctx.daily(me, "2026-12-15", "  먼저 인사하기  ")
    assert first.status_code == 200, first.text
    assert "no-store" in first.headers["cache-control"]
    note = first.json()["note"]
    assert note["text"] == "먼저 인사하기" and note["kind"] == "daily" and note["card_id"] is None

    again = ctx.daily(me, "2026-12-15", "끝까지 듣기")
    assert again.json()["note"]["id"] == note["id"]  # 같은 날은 한 건을 덮어쓴다
    assert again.json()["note"]["text"] == "끝까지 듣기"
    assert ctx.daily(me, "2026-12-15", "끝까지 듣기").json()["note"]["id"] == note["id"]

    listed = ctx.get(me, "/daily")
    assert "no-store" in listed.headers["cache-control"]
    assert [n["text"] for n in listed.json()["items"]] == ["끝까지 듣기"]

    cleared = ctx.daily(me, "2026-12-15", "   ")
    assert cleared.status_code == 200 and cleared.json() == {"note": None, "kept_existing": False}
    assert ctx.get(me, "/daily").json() == {"items": [], "next_before": None}
    assert ctx.daily(me, "2026-12-15", "").json()["note"] is None  # 없는 날 빈 글도 200


@pytest.mark.asyncio
async def test_daily_keep_existing_leaves_server_note(ctx: Ctx):
    me = await ctx.user()
    ctx.daily(me, "2026-12-10", "서버에 있는 한 줄")
    kept = ctx.daily(me, "2026-12-10", "기기에 남은 한 줄", keep=True)
    assert kept.json()["kept_existing"] is True and kept.json()["note"]["text"] == "서버에 있는 한 줄"
    added = ctx.daily(me, "2026-12-09", "기기에 남은 한 줄", keep=True)
    assert added.json()["kept_existing"] is False and added.json()["note"]["text"] == "기기에 남은 한 줄"


@pytest.mark.asyncio
async def test_dates_future_and_too_old_rejected_past_allowed(ctx: Ctx):
    me = await ctx.user()
    assert ctx.daily(me, "2026-12-16", "내일").status_code == 422
    assert ctx.daily(me, "2024-12-31", "너무 오래").status_code == 422
    assert ctx.daily(me, "2026-09-21", "예전 기기 한 줄").status_code == 200
    assert ctx.pray(me, "내일", day="2026-12-16").status_code == 422
    assert ctx.pray(me, "예전", day="2026-10-01").status_code == 201


@pytest.mark.asyncio
async def test_length_limits_match_web(ctx: Ctx):
    me = await ctx.user()
    assert ctx.daily(me, "2026-12-15", "가" * 200).status_code == 200
    assert ctx.daily(me, "2026-12-15", "가" * 201).status_code == 422
    assert ctx.pray(me, "가" * 100).status_code == 201
    assert ctx.pray(me, "가" * 101).status_code == 422
    assert ctx.pray(me, "").status_code == 422
    assert ctx.pray(me, "   ").status_code == 422


@pytest.mark.asyncio
async def test_pray_accumulates_and_resend_is_one(ctx: Ctx):
    me = await ctx.user()
    card = uuid.uuid4()
    first_id = uuid.uuid4()
    first = ctx.pray(me, "  가족을 위해  ", first_id, card=str(card))
    assert first.status_code == 201, first.text
    assert first.json()["text"] == "가족을 위해" and first.json()["card_id"] == str(card)
    assert ctx.pray(me, "가족을 위해", first_id).json()["id"] == str(first_id)  # 재전송은 한 건
    ctx.pray(me, "오늘 하루 감사")
    ctx.pray(me, "어제 마음", day="2026-12-14")

    items = ctx.get(me, "/pray").json()["items"]
    assert [n["text"] for n in items] == ["오늘 하루 감사", "가족을 위해", "어제 마음"]
    assert {n["kind"] for n in items} == {"pray"}
    assert ctx.get(me, "/daily").json()["items"] == []  # 종류가 섞이지 않는다


@pytest.mark.asyncio
async def test_others_notes_cannot_be_read_or_deleted(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    mine = ctx.daily(me, "2026-12-15", "내 한 줄").json()["note"]["id"]
    theirs_id = uuid.uuid4()
    ctx.pray(other, "남의 한 줄", theirs_id)
    ctx.daily(other, "2026-12-15", "남의 오늘")

    assert [n["text"] for n in ctx.get(me, "/daily").json()["items"]] == ["내 한 줄"]
    assert ctx.get(me, "/pray").json()["items"] == []
    assert ctx.delete(me, str(theirs_id)).status_code == 404
    assert ctx.pray(me, "남의 id 로", theirs_id).status_code == 409  # 남의 id 로 덮어쓰거나 읽지 못한다
    assert [n["text"] for n in ctx.get(other, "/pray").json()["items"]] == ["남의 한 줄"]

    gone = ctx.delete(me, mine)
    assert gone.status_code == 204
    assert ctx.delete(me, mine).status_code == 404
    assert ctx.get(me, "/daily").json()["items"] == []
    assert [n["text"] for n in ctx.get(other, "/daily").json()["items"]] == ["남의 오늘"]


@pytest.mark.asyncio
async def test_list_pages_by_date(ctx: Ctx):
    me = await ctx.user()
    for day in ("2026-12-11", "2026-12-12", "2026-12-13"):
        ctx.daily(me, day, f"한 줄 {day}")
    page = ctx.get(me, "/daily?limit=2").json()
    assert [n["note_date"] for n in page["items"]] == ["2026-12-13", "2026-12-12"]
    assert page["next_before"] == "2026-12-12"
    rest = ctx.get(me, "/daily?limit=2&before=2026-12-12").json()
    assert [n["note_date"] for n in rest["items"]] == ["2026-12-11"] and rest["next_before"] is None


@pytest.mark.asyncio
async def test_account_delete_purges_only_own_notes(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.daily(me, "2026-12-15", "내 한 줄")
    ctx.pray(me, "내 마음")
    ctx.meditate(me, uuid.uuid4(), 0, "내 묵상")
    ctx.daily(other, "2026-12-15", "남의 한 줄")

    await NoteRepository(ctx.session).delete_for_user(me.id)
    await ctx.session.commit()

    rows = (await ctx.session.execute(select(HoondokNote))).scalars().all()
    assert [r.user_id for r in rows] == [other.id]


# --- 묵상 답 (API-HD-146·147) --------------------------------------------------------


@pytest.mark.asyncio
async def test_meditate_put_overwrites_one_per_question_and_empty_deletes(ctx: Ctx):
    me = await ctx.user()
    summary = uuid.uuid4()
    first = ctx.meditate(me, summary, 0, "  먼저 다가간 순간  ")
    assert first.status_code == 200, first.text
    assert "no-store" in first.headers["cache-control"]
    note = first.json()["note"]
    assert note["text"] == "먼저 다가간 순간" and note["question"] == "질문 0" and note["volume"] == "천성경"
    assert note["note_date"] == "2026-12-15" and note["section_position"] == 3

    ctx.today = date(2026, 12, 17)
    again = ctx.meditate(me, summary, 0, "다시 쓴 답")
    assert again.json()["note"]["id"] == note["id"]  # 같은 요약·질문은 한 건을 덮어쓴다
    assert again.json()["note"]["note_date"] == "2026-12-17"  # [가정] 마지막으로 저장한 서비스 하루
    ctx.meditate(me, summary, 1, "둘째 질문의 답")

    items = ctx.get(me, "/meditate").json()["items"]
    assert sorted((n["question_index"], n["text"]) for n in items) == [
        (0, "다시 쓴 답"),
        (1, "둘째 질문의 답"),
    ]
    rows = (await ctx.session.execute(select(HoondokNote).where(col(HoondokNote.kind) == "meditate"))).scalars().all()
    assert len(rows) == 2

    cleared = ctx.meditate(me, summary, 0, "   ")
    assert cleared.status_code == 200 and cleared.json() == {"note": None}
    assert [n["question_index"] for n in ctx.get(me, "/meditate").json()["items"]] == [1]
    assert ctx.meditate(me, uuid.uuid4(), 0, "").json() == {"note": None}  # 없는 답 빈 글도 200


@pytest.mark.asyncio
async def test_meditate_length_and_question_index_limits(ctx: Ctx):
    me = await ctx.user()
    assert ctx.meditate(me, uuid.uuid4(), 0, "가" * 500).status_code == 200
    assert ctx.meditate(me, uuid.uuid4(), 0, "가" * 501).status_code == 422
    assert ctx.meditate(me, uuid.uuid4(), 4, "답").status_code == 200
    assert ctx.meditate(me, uuid.uuid4(), 5, "답").status_code == 422
    assert ctx.meditate(me, uuid.uuid4(), -1, "답").status_code == 422


@pytest.mark.asyncio
async def test_meditate_filters_by_volume_and_summary_and_stays_out_of_other_lists(
    ctx: Ctx,
):
    me, other = await ctx.user(), await ctx.user()
    a, b, c = uuid.uuid4(), uuid.uuid4(), uuid.uuid4()
    ctx.meditate(me, a, 0, "천성경 첫 요약", volume="천성경")
    ctx.meditate(me, b, 0, "천성경 둘째 요약", volume="천성경", position=None)
    ctx.meditate(me, c, 0, "평화경 요약", volume="평화경")
    theirs = ctx.meditate(other, a, 0, "남의 묵상").json()["note"]["id"]

    volume = ctx.get(me, "/meditate?volume=천성경").json()["items"]
    assert sorted(n["text"] for n in volume) == ["천성경 둘째 요약", "천성경 첫 요약"]
    assert [n["text"] for n in ctx.get(me, f"/meditate?summary_id={a}").json()["items"]] == ["천성경 첫 요약"]
    assert ctx.get(me, "/daily").json()["items"] == [] and ctx.get(me, "/pray").json()["items"] == []

    assert ctx.delete(me, theirs).status_code == 404  # 남의 답은 API-HD-117 로도 못 지운다
    mine = volume[0]["id"]
    assert ctx.delete(me, mine).status_code == 204
    assert len(ctx.get(me, "/meditate").json()["items"]) == 2
    assert [n["text"] for n in ctx.get(other, "/meditate").json()["items"]] == ["남의 묵상"]


@pytest.mark.asyncio
async def test_meditate_concurrent_first_answer_ends_as_one(ctx: Ctx, monkeypatch):
    """같은 질문의 첫 답을 다른 요청이 먼저 넣어 부분 unique 에 걸리면, 다시 읽어 그 한 건을 덮어쓴다."""
    user_id = (await ctx.user()).id  # rollback 이 객체를 만료시키므로 id 를 먼저 꺼낸다
    summary = uuid.uuid4()
    repo = NoteRepository(ctx.session)
    real_commit = repo.commit
    calls = 0

    async def racing_commit() -> None:
        nonlocal calls
        calls += 1
        if calls == 1:
            await repo.rollback()
            ctx.session.add(
                HoondokNote(
                    user_id=user_id,
                    kind="meditate",
                    note_date=TODAY,
                    summary_id=summary,
                    question_index=0,
                    text="먼저 온 답",
                )
            )
            await real_commit()
            raise IntegrityError("INSERT", {}, Exception("unique"))
        await real_commit()

    monkeypatch.setattr(repo, "commit", racing_commit)
    data = MeditateNoteInput(summary_id=summary, question_index=0, question="질문 0", volume="천성경", text="내 답")
    saved = await NoteService(repo, lambda: TODAY).save_meditate(user_id, data)

    rows = (await ctx.session.execute(select(HoondokNote).where(col(HoondokNote.kind) == "meditate"))).scalars().all()
    assert len(rows) == 1 and rows[0].text == "내 답"
    assert saved.note is not None and saved.note.id == rows[0].id


@pytest.mark.asyncio
async def test_meditate_list_pages_by_date(ctx: Ctx):
    me = await ctx.user()
    for day in (11, 12, 13):
        ctx.today = date(2026, 12, day)
        ctx.meditate(me, uuid.uuid4(), 0, f"답 {day}")
    first = ctx.get(me, "/meditate?limit=1").json()
    assert [n["text"] for n in first["items"]] == ["답 13"] and first["next_before"] == "2026-12-13"
    second = ctx.get(me, "/meditate?limit=1&before=2026-12-13").json()
    assert [n["text"] for n in second["items"]] == ["답 12"] and second["next_before"] == "2026-12-12"
    last = ctx.get(me, "/meditate?limit=1&before=2026-12-12").json()
    assert [n["text"] for n in last["items"]] == ["답 11"] and last["next_before"] is None


# --- 마이그레이션 a8eea67ed7d3 ---------------------------------------------------------

VERSIONS = Path(__file__).parents[1] / "alembic/versions"


def _migration(filename: str):
    spec = importlib.util.spec_from_file_location(filename.removesuffix(".py"), VERSIONS / filename)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


USER_ID = uuid.UUID(int=1)
NOW = datetime(2026, 12, 15, tzinfo=UTC)


def _add_user(connection) -> None:
    users = User.__table__  # pyright: ignore[reportAttributeAccessIssue]
    users.create(connection)
    connection.execute(
        insert(users).values(
            id=USER_ID,
            email="a@example.com",
            display_name="나",
            timezone="Asia/Seoul",
            created_at=NOW,
            session_version=0,
        )
    )


def _insert(
    connection,
    kind: str,
    day: int,
    summary: uuid.UUID | None = None,
    q: int | None = None,
) -> None:
    # 원본 SQLite daily 인덱스(zq7f8a9b0c1d)는 sqlite_where 가 없어 (user, note_date) 전체 unique 다 — 행마다 날짜를 다르게 둔다
    values = {
        "id": uuid.uuid4(),
        "user_id": USER_ID,
        "kind": kind,
        "note_date": date(2026, 12, day),
        "text": "글",
    }
    if summary is not None:
        values |= {"summary_id": summary, "question_index": q}
    table = HoondokNote.__table__  # pyright: ignore[reportAttributeAccessIssue]
    connection.execute(insert(table).values(**values, created_at=NOW, updated_at=NOW))


def _up_down_up(connection) -> None:
    from alembic.migration import MigrationContext
    from alembic.operations import Operations

    base = _migration("zq7f8a9b0c1d_add_hoondok_notes.py")
    meditate = _migration("a8eea67ed7d3_hoondok_notes_meditate.py")
    with Operations.context(MigrationContext.configure(connection)):
        base.upgrade()
        _insert(connection, "daily", 1)
        meditate.upgrade()
        summary = uuid.UUID(int=2)
        _insert(connection, "meditate", 2, summary, 0)
        with pytest.raises(IntegrityError), connection.begin_nested():
            _insert(connection, "meditate", 3, summary, 0)  # 같은 요약·질문은 한 건
        with pytest.raises(IntegrityError), connection.begin_nested():
            _insert(connection, "unknown", 4)

        meditate.downgrade()
        columns = {c["name"] for c in inspect(connection).get_columns("hoondok_notes")}
        assert "summary_id" not in columns and "question" not in columns
        indexes = {i["name"] for i in inspect(connection).get_indexes("hoondok_notes")}
        assert {
            "ix_hoondok_notes_user_id",
            "uq_hoondok_notes_daily_user_date",
        } <= indexes
        kinds = [r[0] for r in connection.execute(sql("SELECT kind FROM hoondok_notes")).all()]
        assert kinds == ["daily"]  # 되돌리면 묵상 답은 지워진다
        with pytest.raises(IntegrityError), connection.begin_nested():
            _insert(connection, "meditate", 5)

        meditate.upgrade()
        _insert(connection, "meditate", 6, summary, 1)
        indexes = {i["name"] for i in inspect(connection).get_indexes("hoondok_notes")}
        assert "uq_hoondok_notes_meditate_user_summary_question" in indexes


def test_meditate_migration_upgrade_downgrade_upgrade_on_sqlite(tmp_path):
    engine = create_engine(f"sqlite:///{tmp_path}/notes.db")
    with engine.begin() as connection:
        _add_user(connection)
        _up_down_up(connection)
    engine.dispose()


NOTES_PG_URL = os.environ.get("NOTES_MIGRATION_TEST_DATABASE_URL")


@pytest.mark.skipif(not NOTES_PG_URL, reason="격리 PostgreSQL 명시 URL 필요")
@pytest.mark.asyncio
async def test_meditate_migration_on_postgres():
    """격리 PG 의 임시 스키마에서 업·다운·업을 돌린다(끝나면 스키마째 지운다)."""
    assert NOTES_PG_URL and NOTES_PG_URL.startswith("postgresql+asyncpg://")
    engine = create_async_engine(NOTES_PG_URL)
    schema = f"notes_{uuid.uuid4().hex[:12]}"

    def run(connection) -> None:
        connection.execute(sql(f"SET search_path TO {schema}"))
        _add_user(connection)
        _up_down_up(connection)

    try:
        async with engine.begin() as conn:
            await conn.execute(sql(f"CREATE SCHEMA {schema}"))
            await conn.run_sync(run)
    finally:
        async with engine.begin() as conn:
            await conn.execute(sql(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()
