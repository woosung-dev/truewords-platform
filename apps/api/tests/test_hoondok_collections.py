"""나만의 모음 (API-HD-100~106) — 기본 모음 · 이름 · 남의 모음 · 담기/빼기 멱등 · 내 책갈피 collection_ids · 인증·CSRF · 계정 삭제."""

import uuid
from datetime import date

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import event, func, select, text
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col

from app.main import app
from app.modules.hoondok.ai_daily_models import AiDailyContent
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository
from app.modules.hoondok.collections.collections_service import CardCollectionService
from app.modules.hoondok.dependencies import get_card_collection_service, get_card_service
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import CardCollection, CardCollectionItem, CardReceipt, ContentRight, WordCard
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User

TODAY = date(2026, 12, 15)
URL = "/hoondok/me/collections"
XHR = {"X-Requested-With": "XMLHttpRequest"}
DEFAULT_NAME = "다시 읽고 싶은 말씀"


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

    async def card(self, n: int, *receivers: User, status: str = "active", work_title: str = "천성경") -> uuid.UUID:
        card = WordCard(
            id=uuid.UUID(int=n),
            text=f"말씀 {n}",
            volume="천성경.pdf",
            chunk_id=f"chunk-{n}",
            chunk_index=n,
            work_title=work_title,
            source_label=f"{work_title} p.{n}",
            status=status,
        )
        self.session.add(card)
        for user in receivers:
            self.session.add(CardReceipt(user_id=user.id, card_id=card.id, received_on=TODAY))
        await self.session.commit()
        return card.id

    def as_(self, user: User | None) -> TestClient:
        self.viewer = user
        return self.client

    def default_id(self, user: User) -> str:
        items = self.as_(user).get(URL).json()["items"]
        return next(c["id"] for c in items if c["is_default"])

    def create(self, user: User, name: str) -> str:
        res = self.as_(user).post(URL, json={"name": name}, headers=XHR)
        assert res.status_code == 201, res.text
        return res.json()["id"]

    def put(self, user: User | None, card_id: uuid.UUID, ids: list[str], headers: dict | None = None):
        return self.as_(user).put(
            f"/hoondok/me/cards/{card_id}/collections",
            json={"collection_ids": ids},
            headers=XHR if headers is None else headers,
        )


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [
        User,
        WordCard,
        CardReceipt,
        ContentRight,
        AiDailyContent,
        MeditationRecordRow,
        CardCollection,
        CardCollectionItem,
    ]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    session.add(ContentRight(volume="천성경.pdf", status="allowed", scope_full_text=True, work_title="천성경"))
    await session.commit()
    c = Ctx(TestClient(app), session)
    cards = CardService(CardRepository(session), lambda: TODAY)
    app.dependency_overrides[get_card_service] = lambda: cards
    app.dependency_overrides[get_card_collection_service] = lambda: CardCollectionService(
        CardCollectionRepository(session), cards, _meditations(session)
    )
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_card_service, get_card_collection_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


def _meditations(session: AsyncSession) -> MeditationRecordService:
    return MeditationRecordService(MeditationRecordRepository(session), MissionLogRepository(session))


async def _count(session: AsyncSession, model, user: User) -> int:
    return (await session.execute(select(func.count()).select_from(model).where(model.user_id == user.id))).scalar_one()


@pytest.mark.asyncio
async def test_401_without_login(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    cid = ctx.default_id(me)
    client = ctx.as_(None)
    assert client.get(URL).status_code == 401
    assert client.post(URL, json={"name": "새"}, headers=XHR).status_code == 401
    assert client.get(f"{URL}/{cid}").status_code == 401
    assert client.patch(f"{URL}/{cid}", json={"name": "새"}, headers=XHR).status_code == 401
    assert client.delete(f"{URL}/{cid}", headers=XHR).status_code == 401
    assert ctx.put(None, card, [cid]).status_code == 401
    assert client.delete(f"{URL}/{cid}/items/{card}", headers=XHR).status_code == 401


@pytest.mark.asyncio
async def test_writes_need_csrf_header(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    cid = ctx.default_id(me)
    client = ctx.as_(me)
    assert client.post(URL, json={"name": "새"}).status_code == 403
    assert client.patch(f"{URL}/{cid}", json={"name": "새"}).status_code == 403
    assert client.delete(f"{URL}/{cid}").status_code == 403
    assert ctx.put(me, card, [cid], headers={}).status_code == 403
    assert client.delete(f"{URL}/{cid}/items/{card}").status_code == 403


@pytest.mark.asyncio
async def test_default_collection_is_created_once(ctx: Ctx):
    me = await ctx.user()
    first = ctx.as_(me).get(URL)
    assert first.status_code == 200, first.text
    assert first.headers["cache-control"] == "private, no-store"
    assert first.json()["items"] == [
        {"id": first.json()["items"][0]["id"], "name": DEFAULT_NAME, "is_default": True, "card_count": 0, "covers": []}
    ]
    assert ctx.as_(me).get(URL).json() == first.json()
    # 담기(API-HD-105)도 같은 기본 모음을 쓴다 — 두 번째가 생기지 않는다
    card = await ctx.card(1, me)
    assert ctx.put(me, card, []).status_code == 200
    assert await _count(ctx.session, CardCollection, me) == 1


@pytest.mark.asyncio
async def test_ensure_default_rereads_when_concurrent_request_created_it(ctx: Ctx):
    """동시 요청이 기본 모음을 먼저 만들어 부분 unique 인덱스에 걸리면 그 행을 다시 읽는다."""
    me = await ctx.user()
    me_id = me.id  # 롤백은 세션의 객체를 만료시키므로 id 를 먼저 잡아 둔다
    winner = CardCollection(user_id=me_id, name=DEFAULT_NAME, is_default=True)
    ctx.session.add(winner)
    await ctx.session.commit()

    class _Racing(CardCollectionRepository):
        seen = False

        async def get_default(self, user_id: uuid.UUID) -> CardCollection | None:
            if not self.seen:  # 첫 조회는 상대 요청이 커밋하기 전이라 비어 있었다
                self.seen = True
                return None
            return await super().get_default(user_id)

    service = CardCollectionService(
        _Racing(ctx.session), CardService(CardRepository(ctx.session), lambda: TODAY), _meditations(ctx.session)
    )
    got = await service.ensure_default(me_id)
    assert got.id == winner.id
    count = select(func.count()).select_from(CardCollection).where(col(CardCollection.user_id) == me_id)
    assert (await ctx.session.execute(count)).scalar_one() == 1
    # 되돌린 뒤에도 같은 세션으로 다음 요청이 된다
    me = await ctx.session.get(User, me_id)
    assert [c["id"] for c in ctx.as_(me).get(URL).json()["items"]] == [str(got.id)]


@pytest.mark.asyncio
async def test_put_creates_default_when_list_never_called(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    assert ctx.put(me, card, []).status_code == 200
    assert await _count(ctx.session, CardCollection, me) == 1


@pytest.mark.asyncio
async def test_collections_per_account_are_capped(ctx: Ctx, monkeypatch):
    monkeypatch.setattr("app.modules.hoondok.collections.collections_service.MAX_COLLECTIONS", 3)
    me, other = await ctx.user(), await ctx.user()
    ctx.default_id(me)
    codes = [ctx.as_(me).post(URL, json={"name": f"모음{i}"}, headers=XHR).status_code for i in range(3)]
    assert codes == [201, 201, 409]
    assert ctx.as_(other).post(URL, json={"name": "남의 모음"}, headers=XHR).status_code == 201


@pytest.mark.asyncio
async def test_collected_cards_per_account_are_capped(ctx: Ctx, monkeypatch):
    """모음 수만 막으면 모음 100개 × 받은 카드 수만큼 늘어난다 — 담은 합계도 막고, 빼기는 언제나 된다."""
    monkeypatch.setattr("app.modules.hoondok.collections.collections_service.MAX_COLLECTED_ITEMS", 2)
    me = await ctx.user()
    default_id = ctx.default_id(me)
    cards = [await ctx.card(n, me) for n in range(3)]
    assert [ctx.put(me, card, [default_id]).status_code for card in cards] == [200, 200, 409]
    assert ctx.put(me, cards[0], [default_id]).status_code == 200  # 이미 담은 카드를 다시 보내는 것은 된다
    assert ctx.put(me, cards[0], []).status_code == 200
    assert ctx.put(me, cards[2], [default_id]).status_code == 200


@pytest.mark.asyncio
async def test_create_rename_and_name_rules(ctx: Ctx):
    me = await ctx.user()
    default_id = ctx.default_id(me)
    res = ctx.as_(me).post(URL, json={"name": "  아침에 읽을  "}, headers=XHR)
    assert res.status_code == 201, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json()["name"] == "아침에 읽을" and res.json()["is_default"] is False
    for bad in ("", "   ", "가" * 21):
        assert ctx.as_(me).post(URL, json={"name": bad}, headers=XHR).status_code == 422
    assert ctx.as_(me).post(URL, json={"name": "가" * 20}, headers=XHR).status_code == 201

    renamed = ctx.as_(me).patch(f"{URL}/{default_id}", json={"name": "늘 곁에"}, headers=XHR)
    assert renamed.status_code == 200, renamed.text
    assert renamed.json()["name"] == "늘 곁에" and renamed.json()["is_default"] is True
    assert ctx.as_(me).patch(f"{URL}/{default_id}", json={"name": " "}, headers=XHR).status_code == 422
    # 기본 모음이 맨 위, 나머지는 최근 만든 것 먼저
    names = [c["name"] for c in ctx.as_(me).get(URL).json()["items"]]
    assert names == ["늘 곁에", "가" * 20, "아침에 읽을"]


@pytest.mark.asyncio
async def test_default_cannot_be_deleted_but_others_can_with_their_items(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    default_id = ctx.default_id(me)
    assert ctx.as_(me).delete(f"{URL}/{default_id}", headers=XHR).status_code == 409

    mine = ctx.create(me, "아침")
    assert ctx.put(me, card, [mine, default_id]).status_code == 200
    assert await _count(ctx.session, CardCollectionItem, me) == 2
    assert ctx.as_(me).delete(f"{URL}/{mine}", headers=XHR).status_code == 204
    assert ctx.as_(me).get(f"{URL}/{mine}").status_code == 404
    assert await _count(ctx.session, CardCollectionItem, me) == 1  # 지운 모음의 항목만 사라진다
    assert await _count(ctx.session, CardReceipt, me) == 1  # 책갈피는 남는다
    assert ctx.as_(me).delete(f"{URL}/{uuid.uuid4()}", headers=XHR).status_code == 404


@pytest.mark.asyncio
async def test_other_users_collection_is_hidden_everywhere(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    card = await ctx.card(1, me, other)
    theirs = ctx.create(other, "남의 모음")
    assert ctx.put(other, card, [theirs]).status_code == 200

    client = ctx.as_(me)
    assert client.get(f"{URL}/{theirs}").status_code == 404
    assert client.patch(f"{URL}/{theirs}", json={"name": "바꿈"}, headers=XHR).status_code == 404
    assert client.delete(f"{URL}/{theirs}", headers=XHR).status_code == 404
    assert client.delete(f"{URL}/{theirs}/items/{card}", headers=XHR).status_code == 404
    assert ctx.put(me, card, [theirs]).status_code == 404
    assert [c["name"] for c in ctx.as_(me).get(URL).json()["items"]] == [DEFAULT_NAME]
    # 남의 모음은 그대로
    detail = ctx.as_(other).get(f"{URL}/{theirs}").json()
    assert detail["name"] == "남의 모음" and [i["card"]["id"] for i in detail["items"]] == [str(card)]


@pytest.mark.asyncio
async def test_only_received_cards_can_be_collected(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    not_mine = await ctx.card(1, other)
    cid = ctx.default_id(me)
    res = ctx.put(me, not_mine, [cid])
    assert res.status_code == 422, res.text
    assert ctx.put(me, uuid.uuid4(), [cid]).status_code == 422


@pytest.mark.asyncio
async def test_put_is_idempotent_and_unchecking_removes(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    default_id = ctx.default_id(me)
    mine = ctx.create(me, "아침")

    res = ctx.put(me, card, [mine, default_id, mine])
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json() == {"card_id": str(card), "collection_ids": [mine, default_id]}
    assert ctx.put(me, card, [mine, default_id]).json() == res.json()
    assert await _count(ctx.session, CardCollectionItem, me) == 2

    assert ctx.put(me, card, [default_id]).json()["collection_ids"] == [default_id]
    assert ctx.as_(me).get(f"{URL}/{mine}").json()["items"] == []
    assert ctx.put(me, card, []).json()["collection_ids"] == []
    assert await _count(ctx.session, CardCollectionItem, me) == 0


@pytest.mark.asyncio
async def test_remove_card_is_idempotent(ctx: Ctx):
    me = await ctx.user()
    card = await ctx.card(1, me)
    cid = ctx.default_id(me)
    assert ctx.put(me, card, [cid]).status_code == 200
    for _ in range(2):
        assert ctx.as_(me).delete(f"{URL}/{cid}/items/{card}", headers=XHR).status_code == 204
    assert ctx.as_(me).delete(f"{URL}/{cid}/items/{uuid.uuid4()}", headers=XHR).status_code == 204
    assert ctx.as_(me).get(f"{URL}/{cid}").json()["items"] == []
    assert await _count(ctx.session, CardReceipt, me) == 1


@pytest.mark.asyncio
async def test_detail_orders_recent_first_and_hides_retired_cards(ctx: Ctx):
    me = await ctx.user()
    a, b = await ctx.card(1, me), await ctx.card(2, me, work_title="평화경")
    retired = await ctx.card(3, me)
    cid = ctx.default_id(me)
    for card in (a, retired, b):  # b 를 가장 나중에 담는다
        assert ctx.put(me, card, [cid]).status_code == 200
    (await ctx.session.get(WordCard, retired)).status = "retired"  # pyright: ignore[reportOptionalMemberAccess]
    await ctx.session.commit()

    detail = ctx.as_(me).get(f"{URL}/{cid}")
    assert detail.status_code == 200, detail.text
    assert detail.headers["cache-control"] == "private, no-store"
    body = detail.json()
    assert [i["card"]["id"] for i in body["items"]] == [str(b), str(a)]
    assert body["card_count"] == 2 and body["items"][0]["received_on"] == TODAY.isoformat()
    summary = ctx.as_(me).get(URL).json()["items"][0]
    assert summary["card_count"] == 2
    assert summary["covers"] == [
        {"card_id": str(b), "work_title": "평화경", "kind": "bookmark"},
        {"card_id": str(a), "work_title": "천성경", "kind": "bookmark"},
    ]
    assert body["meditation_items"] == [] and body["items"][0]["kind"] == "bookmark"


@pytest.mark.asyncio
async def test_my_cards_lists_collection_ids(ctx: Ctx):
    me = await ctx.user()
    a, b = await ctx.card(1, me), await ctx.card(2, me)
    default_id = ctx.default_id(me)
    mine = ctx.create(me, "아침")
    assert ctx.put(me, a, [default_id, mine]).status_code == 200

    res = ctx.as_(me).get("/hoondok/me/cards")
    assert res.status_code == 200, res.text
    by_card = {i["card"]["id"]: i["collection_ids"] for i in res.json()["items"]}
    assert sorted(by_card[str(a)]) == sorted([default_id, mine])
    assert by_card[str(b)] == []


@pytest.mark.asyncio
async def test_account_deletion_empties_both_tables():
    """API-HD-011 — 모음 purger 가 내 모음·항목만 지우고, FK 를 켠 DB 에서도 순서가 맞다."""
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
    card = WordCard(
        text="말씀", volume="천성경.pdf", chunk_id="c", chunk_index=0, work_title="천성경", source_label="천성경 p.1"
    )
    session.add_all([me, other, card])
    await session.commit()
    for user in (me, other):
        collection = CardCollection(user_id=user.id, name=DEFAULT_NAME, is_default=True)
        session.add(collection)
        await session.commit()
        session.add(CardCollectionItem(collection_id=collection.id, user_id=user.id, card_id=card.id))
        await session.commit()

    await CardCollectionRepository(session).delete_for_user(me.id)
    await session.commit()
    assert await _count(session, CardCollection, me) == 0
    assert await _count(session, CardCollectionItem, me) == 0
    assert await _count(session, CardCollection, other) == 1
    assert await _count(session, CardCollectionItem, other) == 1
    await session.close()
    await engine.dispose()
