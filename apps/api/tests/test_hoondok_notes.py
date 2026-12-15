"""한 줄 기록 (API-HD-113~117) — 로그인·CSRF · daily 멱등·빈 글 삭제·서버 우선 올리기 · pray 누적·재전송 한 건 ·
날짜·길이 거절 · 남의 한 줄 조회·삭제 불가 · 목록 쪽 나누기 · 계정 삭제."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel

from app.main import app
from app.modules.hoondok.dependencies import get_note_service
from app.modules.hoondok.note_models import HoondokNote
from app.modules.hoondok.notes.notes_repository import NoteRepository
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

    def get(self, user: User | None, path: str):
        self.viewer = user
        return self.client.get(URL + path)

    def delete(self, user: User | None, note_id: str):
        self.viewer = user
        return self.client.delete(f"{URL}/{note_id}", headers=XHR)


@pytest.fixture
async def ctx():
    engine = create_async_engine(
        "sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False}
    )
    tables = [User, UserIdentity, HoondokNote]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_note_service] = lambda: NoteService(NoteRepository(session), lambda: TODAY)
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


@pytest.mark.asyncio
async def test_writes_require_csrf_header(ctx: Ctx):
    ctx.viewer = await ctx.user()
    assert ctx.client.put(f"{URL}/daily/2026-12-15", json={"text": "한 줄"}).status_code == 403
    body = {"id": str(uuid.uuid4()), "note_date": "2026-12-15", "text": "한 줄"}
    assert ctx.client.post(f"{URL}/pray", json=body).status_code == 403
    assert ctx.client.delete(f"{URL}/{uuid.uuid4()}").status_code == 403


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
    ctx.daily(other, "2026-12-15", "남의 한 줄")

    await NoteRepository(ctx.session).delete_for_user(me.id)
    await ctx.session.commit()

    rows = (await ctx.session.execute(select(HoondokNote))).scalars().all()
    assert [r.user_id for r in rows] == [other.id]
