"""남긴 훈독 카드 (API-HD-107~112) — 남기기·고치기 멱등 · 그날 말씀에 없는 문장 · 마치지 않은 기록 · 인증·CSRF
· 남기지 않기와 모음 항목 · 건넨 시각 · 본인 카드만 · 모음 담기/빼기 · 장수·상세 · 계정 삭제."""

import uuid
from datetime import UTC, date, datetime

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select, text
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository
from app.modules.hoondok.collections.collections_service import CardCollectionService
from app.modules.hoondok.dependencies import get_card_collection_service, get_card_service
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_router import get_meditation_record_service
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.meditate_record.record_text import marked_texts
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import (
    CardCollection,
    CardCollectionItem,
    CardReceipt,
    ContentRight,
    MissionLog,
    VolumeSection,
    WordCard,
)
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity

TODAY = date(2026, 12, 15)
VOLUME = "천성경.pdf"
PARAGRAPH = "12 하나님은 참사랑의 주인이십니다. 사랑은 주는 데서 시작합니다. (천성경 1편)"
KEY = "사랑은 주는 데서 시작합니다."
MARKED = marked_texts([PARAGRAPH], ["0:0-17"])[0]
VOW = "점심에 어머니께 전화"
XHR = {"X-Requested-With": "XMLHttpRequest"}
CARD = "/hoondok/me/meditate/record/card"
CARDS = "/hoondok/me/meditate/record/cards"
COLLECTIONS = "/hoondok/me/collections"


def progress(**over) -> dict:
    base = {
        "v": 2,
        "at": 4,
        "short": False,
        "completed": [1, 2, 3, 4],
        "skipped": [],
        "choice": {"find": 1, "act": 3},
        "lines": {"find": "", "act": VOW},
        "prayed": True,
        "finished": True,
        "marks": ["0:0-17"],
    }
    return {**base, **over}


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession, content_id: uuid.UUID) -> None:
        self.client = client
        self.session = session
        self.content_id = content_id
        self.viewer: User | None = None

    async def user(self) -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name="나")
        self.session.add(user)
        await self.session.commit()
        return user

    async def record(self, user: User, day: date = TODAY, finished: bool = True, **over) -> uuid.UUID:
        finished_at = datetime(day.year, day.month, day.day, 9, tzinfo=UTC) if finished else None
        prog = progress(**over) if finished else progress(finished=False, at=2, completed=[1], **over)
        row = MeditationRecordRow(
            user_id=user.id, content_id=self.content_id, open_date=day, progress=prog, finished_at=finished_at
        )
        self.session.add(row)
        await self.session.commit()
        return row.id

    def as_(self, user: User | None) -> TestClient:
        self.viewer = user
        return self.client

    def keep(
        self, user: User | None, sentence: str, include_vow: bool = False, headers: dict | None = None, content=None
    ):
        body = {"content_id": str(content or self.content_id), "sentence": sentence, "include_vow": include_vow}
        return self.as_(user).put(CARD, json=body, headers=XHR if headers is None else headers)

    def cards(self, user: User) -> list[dict]:
        res = self.as_(user).get(CARDS)
        assert res.status_code == 200, res.text
        return res.json()["items"]

    def default_id(self, user: User) -> str:
        return next(c["id"] for c in self.as_(user).get(COLLECTIONS).json()["items"] if c["is_default"])

    def put_collections(self, user: User | None, record_id: uuid.UUID, ids: list[str], headers: dict | None = None):
        return self.as_(user).put(
            f"{CARDS}/{record_id}/collections",
            json={"collection_ids": ids},
            headers=XHR if headers is None else headers,
        )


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
        WordCard,
        CardReceipt,
        CardCollection,
        CardCollectionItem,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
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
    session.add_all([content, ContentRight(volume=VOLUME, status="allowed", scope_full_text=True, work_title="천성경")])
    await session.commit()
    session.add(AiDailySchedule(day=TODAY, content_id=content.id))
    await session.commit()
    c = Ctx(TestClient(app), session, content.id)

    def meditations() -> MeditationRecordService:
        return MeditationRecordService(
            MeditationRecordRepository(session), MissionLogRepository(session), today_fn=lambda: TODAY
        )

    cards = CardService(CardRepository(session), lambda: TODAY)
    app.dependency_overrides[get_meditation_record_service] = meditations
    app.dependency_overrides[get_card_service] = lambda: cards
    app.dependency_overrides[get_card_collection_service] = lambda: CardCollectionService(
        CardCollectionRepository(session), cards, meditations()
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_meditation_record_service, get_card_service, get_card_collection_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


async def _items(session: AsyncSession, user: User) -> int:
    q = select(func.count()).select_from(CardCollectionItem).where(col(CardCollectionItem.user_id) == user.id)
    return (await session.execute(q)).scalar_one()


@pytest.mark.asyncio
async def test_keep_and_edit_is_idempotent(ctx: Ctx):
    me = await ctx.user()
    rid = await ctx.record(me)

    first = ctx.keep(me, f"  {MARKED} ")
    assert first.status_code == 200, first.text
    assert first.headers["cache-control"] == "private, no-store"
    card = first.json()
    assert card == {
        "record_id": str(rid),
        "open_date": TODAY.isoformat(),
        "sentence": MARKED,
        "include_vow": False,
        "vow": None,
        "source_label": "천성경 1편 1장",
        "work_title": "천성경",
        "kept_at": card["kept_at"],
        "shared_at": None,
        "collection_ids": [],
    }
    assert ctx.keep(me, MARKED).json() == card  # 같은 요청 반복 → 같은 결과

    edited = ctx.keep(me, KEY, include_vow=True).json()
    assert (edited["sentence"], edited["vow"], edited["kept_at"]) == (KEY, VOW, card["kept_at"])

    listed = ctx.as_(me).get(CARDS)
    assert listed.headers["cache-control"] == "private, no-store"
    assert listed.json() == {"items": [edited]}  # 장수·합계 필드 없음


@pytest.mark.asyncio
async def test_vow_is_the_picked_option_not_the_added_line(ctx: Ctx):
    """보기를 고르고 덧붙인 글은 지난 훈독에만 보인다 — 남에게 보내는 카드의 다짐에는 넣지 않는다."""
    me = await ctx.user()
    await ctx.record(me, choice={"find": 1, "act": 0}, lines={"find": "", "act": "혼자 보려고 적은 글"})
    assert ctx.keep(me, KEY, include_vow=True).json()["vow"] == "a"


@pytest.mark.asyncio
async def test_sentence_must_be_in_that_days_text(ctx: Ctx):
    me = await ctx.user()
    await ctx.record(me)
    res = ctx.keep(me, "지어낸 문장입니다.")
    assert res.status_code == 422 and res.json() == {"detail": "그날 말씀에 있는 문장만 카드에 남길 수 있어요"}
    assert ctx.keep(me, PARAGRAPH).status_code == 422  # 밑줄을 긋지 않은 단락 전체도 안 된다
    assert ctx.cards(me) == []


@pytest.mark.asyncio
async def test_unfinished_or_not_today_or_no_vow_is_rejected(ctx: Ctx):
    me = await ctx.user()
    assert ctx.keep(me, KEY).status_code == 409  # 기록 없음
    await ctx.record(me, finished=False)
    res = ctx.keep(me, KEY)
    assert res.status_code == 409 and res.json() == {"detail": "마친 훈독에만 카드를 남길 수 있어요"}
    assert ctx.keep(me, KEY, content=uuid.uuid4()).status_code == 409  # 오늘 편성분이 아님

    other = await ctx.user()
    await ctx.record(other, choice={"find": 1, "act": None}, lines={"find": "", "act": ""}, completed=[1, 2, 4])
    assert ctx.keep(other, KEY, include_vow=True).status_code == 422  # 넣을 다짐이 없다
    assert ctx.keep(other, KEY).json()["vow"] is None


@pytest.mark.asyncio
async def test_401_without_login_and_403_without_header(ctx: Ctx):
    me = await ctx.user()
    rid = await ctx.record(me)
    cid = ctx.default_id(me)
    anon = ctx.as_(None)
    assert ctx.keep(None, KEY).status_code == 401
    assert anon.get(CARDS).status_code == 401
    assert anon.delete(f"{CARDS}/{rid}", headers=XHR).status_code == 401
    assert anon.post(f"{CARDS}/{rid}/shared", headers=XHR).status_code == 401
    assert ctx.put_collections(None, rid, [cid]).status_code == 401
    assert anon.delete(f"{COLLECTIONS}/{cid}/meditation-items/{rid}", headers=XHR).status_code == 401

    assert ctx.keep(me, KEY, headers={}).status_code == 403
    client = ctx.as_(me)
    assert client.delete(f"{CARDS}/{rid}").status_code == 403
    assert client.post(f"{CARDS}/{rid}/shared").status_code == 403
    assert ctx.put_collections(me, rid, [cid], headers={}).status_code == 403
    assert client.delete(f"{COLLECTIONS}/{cid}/meditation-items/{rid}").status_code == 403
    assert ctx.cards(me) == []


@pytest.mark.asyncio
async def test_remove_clears_card_and_collection_items(ctx: Ctx):
    me = await ctx.user()
    rid = await ctx.record(me)
    assert ctx.keep(me, KEY).status_code == 200
    cid = ctx.default_id(me)
    assert ctx.put_collections(me, rid, [cid]).status_code == 200
    assert ctx.as_(me).post(f"{CARDS}/{rid}/shared", headers=XHR).status_code == 200

    for _ in range(2):  # 남기지 않기는 멱등
        assert ctx.as_(me).delete(f"{CARDS}/{rid}", headers=XHR).status_code == 204
    assert ctx.cards(me) == []
    assert await _items(ctx.session, me) == 0
    assert ctx.as_(me).get(f"{COLLECTIONS}/{cid}").json()["card_count"] == 0
    row = await ctx.session.get(MeditationRecordRow, rid)
    await ctx.session.refresh(row)
    assert row is not None and row.finished_at is not None  # 훈독 기록 자체는 남는다
    assert (row.card_sentence, row.card_include_vow, row.card_kept_at, row.card_shared_at) == (None, False, None, None)

    # 다시 남기면 새로 남긴 카드 — 건넨 시각도 비어 있다
    assert ctx.keep(me, KEY).json()["shared_at"] is None


@pytest.mark.asyncio
async def test_shared_keeps_first_time(ctx: Ctx):
    me = await ctx.user()
    rid = await ctx.record(me)
    assert ctx.as_(me).post(f"{CARDS}/{rid}/shared", headers=XHR).status_code == 404  # 남긴 카드 없음
    ctx.keep(me, KEY)

    first = ctx.as_(me).post(f"{CARDS}/{rid}/shared", headers=XHR)
    assert first.status_code == 200, first.text
    assert first.headers["cache-control"] == "private, no-store"
    shared_at = first.json()["shared_at"]
    assert shared_at is not None
    assert ctx.as_(me).post(f"{CARDS}/{rid}/shared", headers=XHR).json()["shared_at"] == shared_at
    assert ctx.keep(me, MARKED).json()["shared_at"] == shared_at  # 고쳐도 건넨 시각은 유지
    assert ctx.cards(me)[0]["shared_at"] == shared_at


@pytest.mark.asyncio
async def test_other_users_cards_are_not_visible(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    mine = await ctx.record(me)
    theirs = await ctx.record(other)
    ctx.keep(me, KEY)
    ctx.keep(other, MARKED)

    assert [c["record_id"] for c in ctx.cards(me)] == [str(mine)]
    client = ctx.as_(me)
    assert client.delete(f"{CARDS}/{theirs}", headers=XHR).status_code == 404
    assert client.post(f"{CARDS}/{theirs}/shared", headers=XHR).status_code == 404
    assert ctx.put_collections(me, theirs, [ctx.default_id(me)]).status_code == 422
    assert [c["sentence"] for c in ctx.cards(other)] == [MARKED]  # 남의 요청에 지워지지 않는다


@pytest.mark.asyncio
async def test_list_hides_cards_whose_rights_were_withdrawn(ctx: Ctx):
    me = await ctx.user()
    rid = await ctx.record(me)
    ctx.keep(me, KEY)
    right = (await ctx.session.execute(select(ContentRight))).scalar_one()
    right.scope_full_text = False
    await ctx.session.commit()
    assert ctx.cards(me) == []
    assert ctx.as_(me).post(f"{CARDS}/{rid}/shared", headers=XHR).status_code == 404


@pytest.mark.asyncio
async def test_collections_hold_meditation_cards(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    rid = await ctx.record(me)
    assert ctx.put_collections(me, rid, [ctx.default_id(me)]).status_code == 422  # 남기지 않은 카드
    ctx.keep(me, KEY)

    bookmark = WordCard(
        text="말씀",
        volume=VOLUME,
        chunk_id="c",
        chunk_index=0,
        work_title="평화경",
        source_label="평화경 p.1",
        status="active",
    )
    ctx.session.add(bookmark)
    await ctx.session.commit()
    ctx.session.add(CardReceipt(user_id=me.id, card_id=bookmark.id, received_on=TODAY))
    await ctx.session.commit()

    default_id = ctx.default_id(me)
    mine = ctx.as_(me).post(COLLECTIONS, json={"name": "아침"}, headers=XHR).json()["id"]
    put = ctx.as_(me).put(
        f"/hoondok/me/cards/{bookmark.id}/collections", json={"collection_ids": [default_id]}, headers=XHR
    )
    assert put.status_code == 200, put.text
    res = ctx.put_collections(me, rid, [default_id, mine, default_id])
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json() == {"record_id": str(rid), "collection_ids": [default_id, mine]}
    assert ctx.put_collections(me, rid, [default_id, mine]).json() == res.json()  # 멱등
    assert sorted(ctx.cards(me)[0]["collection_ids"]) == sorted([default_id, mine])
    # 같은 모음에 훈독 카드가 있어도 내 책갈피(API-HD-051)의 collection_ids 는 책갈피 것만
    by_card = {i["card"]["id"]: i["collection_ids"] for i in ctx.as_(me).get("/hoondok/me/cards").json()["items"]}
    assert by_card == {str(bookmark.id): [default_id]}

    summaries = {c["id"]: c for c in ctx.as_(me).get(COLLECTIONS).json()["items"]}
    assert summaries[default_id]["card_count"] == 2
    assert [c["kind"] for c in summaries[default_id]["covers"]] == ["meditation", "bookmark"]  # 최근 담은 것 먼저
    assert summaries[default_id]["covers"][0] == {"card_id": str(rid), "work_title": "천성경", "kind": "meditation"}
    assert summaries[mine]["card_count"] == 1

    detail = ctx.as_(me).get(f"{COLLECTIONS}/{default_id}").json()
    assert detail["card_count"] == 2
    assert [i["kind"] for i in detail["items"]] == ["bookmark"]
    assert [(i["kind"], i["card"]["record_id"], i["card"]["sentence"]) for i in detail["meditation_items"]] == [
        ("meditation", str(rid), KEY)
    ]

    # 남의 모음은 404
    theirs = ctx.default_id(other)
    assert ctx.put_collections(me, rid, [theirs]).status_code == 404
    assert ctx.as_(me).delete(f"{COLLECTIONS}/{theirs}/meditation-items/{rid}", headers=XHR).status_code == 404

    # 빼기 — 멱등, 카드는 남는다
    for _ in range(2):
        assert ctx.as_(me).delete(f"{COLLECTIONS}/{mine}/meditation-items/{rid}", headers=XHR).status_code == 204
    assert ctx.cards(me)[0]["collection_ids"] == [default_id]
    assert ctx.put_collections(me, rid, []).json()["collection_ids"] == []
    assert await _items(ctx.session, me) == 1  # 책갈피 한 장만 남는다
    assert len(ctx.cards(me)) == 1


@pytest.mark.asyncio
async def test_one_card_per_day_when_schedule_changed(ctx: Ctx):
    """편성이 바뀌어 같은 날 기록이 둘이면 마지막에 남긴 카드 한 장만 남는다."""
    me = await ctx.user()
    old_content = ctx.content_id
    old = await ctx.record(me)
    assert ctx.keep(me, KEY).status_code == 200
    assert ctx.put_collections(me, old, [ctx.default_id(me)]).status_code == 200

    new_content = AiDailyContent(**(await ctx.session.get(AiDailyContent, old_content)).model_dump(exclude={"id"}))  # pyright: ignore[reportOptionalMemberAccess]
    ctx.session.add(new_content)
    await ctx.session.commit()
    schedule = await ctx.session.get(AiDailySchedule, TODAY)
    assert schedule is not None
    schedule.content_id = new_content.id
    await ctx.session.commit()
    ctx.content_id = new_content.id
    new = await ctx.record(me)

    assert ctx.keep(me, MARKED).status_code == 200
    assert [(c["record_id"], c["sentence"]) for c in ctx.cards(me)] == [(str(new), MARKED)]
    assert await _items(ctx.session, me) == 0  # 내린 카드의 모음 항목도 빠진다


@pytest.mark.asyncio
async def test_progress_save_keeps_card(ctx: Ctx):
    """API-HD-094 진행 덮어쓰기는 카드 칼럼을 건드리지 않는다."""
    me = await ctx.user()
    await ctx.record(me)
    card = ctx.keep(me, KEY).json()
    body = {"content_id": str(ctx.content_id), "progress": progress(), "source": "user"}
    assert ctx.as_(me).put("/hoondok/me/meditate/record", json=body, headers=XHR).status_code == 200
    assert ctx.cards(me) == [card]


@pytest.mark.asyncio
async def test_account_deletion_removes_cards_and_items():
    """API-HD-011 — 모음 purger 다음 네 단계 훈독 purger. FK 를 켠 DB 에서도 카드·모음 항목이 함께 지워진다."""
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})

    @event.listens_for(engine.sync_engine, "connect")
    def _fk_on(dbapi_conn, _record) -> None:  # pyright: ignore[reportUnusedFunction]
        dbapi_conn.execute("PRAGMA foreign_keys=ON")

    tables = [User, WordCard, AiDailyContent, MeditationRecordRow, CardCollection, CardCollectionItem]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    assert (await session.execute(text("PRAGMA foreign_keys"))).scalar_one() == 1
    me = User(email="me@example.com", password_hash="x", display_name="나")
    other = User(email="other@example.com", password_hash="x", display_name="남")
    session.add_all([me, other])
    await session.commit()
    for user in (me, other):
        row = MeditationRecordRow(
            user_id=user.id,
            content_id=uuid.uuid4(),
            open_date=TODAY,
            progress=progress(),
            finished_at=datetime(2026, 12, 15, 9, tzinfo=UTC),
            card_sentence=KEY,
            card_include_vow=True,
            card_kept_at=datetime(2026, 12, 15, 9, 5, tzinfo=UTC),
            card_shared_at=datetime(2026, 12, 15, 9, 6, tzinfo=UTC),
        )
        collection = CardCollection(user_id=user.id, name="다시 읽고 싶은 말씀", is_default=True)
        session.add_all([row, collection])
        await session.commit()
        session.add(CardCollectionItem(collection_id=collection.id, user_id=user.id, meditation_record_id=row.id))
        await session.commit()

    # identity/dependencies.py 의 purger 순서 그대로 — 모음이 먼저, 네 단계 훈독 기록이 나중
    await CardCollectionRepository(session).delete_for_user(me.id)
    await MeditationRecordRepository(session).delete_for_user(me.id)
    await session.commit()

    def count(model, user: User):
        return select(func.count()).select_from(model).where(model.user_id == user.id)

    assert (await session.execute(count(MeditationRecordRow, me))).scalar_one() == 0
    assert (await session.execute(count(CardCollectionItem, me))).scalar_one() == 0
    assert (await session.execute(count(MeditationRecordRow, other))).scalar_one() == 1
    assert (await session.execute(count(CardCollectionItem, other))).scalar_one() == 1
    await session.close()
    await engine.dispose()


@pytest.mark.asyncio
async def test_item_must_point_at_exactly_one_kind():
    """ENT-HD-032 CHECK — 책갈피와 훈독 카드 중 정확히 하나."""
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, WordCard, AiDailyContent, MeditationRecordRow, CardCollection, CardCollectionItem]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    me = User(email="me@example.com", password_hash="x", display_name="나")
    session.add(me)
    await session.commit()
    collection = CardCollection(user_id=me.id, name="모음")
    session.add(collection)
    await session.commit()
    session.add(CardCollectionItem(collection_id=collection.id, user_id=me.id))
    with pytest.raises(Exception, match="ck_card_collection_items_one_kind|CHECK"):
        await session.commit()
    await session.close()
    await engine.dispose()
