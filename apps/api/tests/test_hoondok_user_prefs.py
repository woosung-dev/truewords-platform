"""화면 설정 (API-HD-120·121) — 즐겨찾기 바꾸기·합집합(device) · 카드 모양 더하기·서버 우선(device)·200개 상한 ·
형광펜 색 · 검증(모르는 키 포함) · 깨진 저장값 · 인증·CSRF · no-store · 본인 것만 · 계정 삭제."""

import base64
import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.hoondok.dependencies import get_user_prefs_service
from app.modules.hoondok.user_prefs.user_prefs_repository import UserPrefsRepository
from app.modules.hoondok.user_prefs.user_prefs_service import UserPrefsService
from app.modules.hoondok.user_prefs_models import CardPhotoRow, UserPrefsRow
from app.modules.identity.dependencies import get_optional_user
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
URL = "/hoondok/me/prefs"
EMPTY = {"menu": [], "works": []}
LOOK = {"format": "feed", "bg": "lake", "src": "full"}
CARD_A, CARD_B = str(uuid.UUID(int=1)), str(uuid.UUID(int=2))


class Ctx:
    def __init__(self, client: TestClient, session: AsyncSession) -> None:
        self.client = client
        self.session = session
        self.viewer: User | None = None

    def as_user(self, user: User | None) -> TestClient:
        self.viewer = user
        return self.client

    async def user(self) -> User:
        user = User(email=f"{uuid.uuid4().hex}@example.com", password_hash="x", display_name="나")
        self.session.add(user)
        await self.session.commit()
        return user

    def patch(self, user: User | None, body: dict):
        return self.as_user(user).patch(URL, headers=XHR, json=body)

    async def rows(self) -> list[UserPrefsRow]:
        self.session.expire_all()
        return list((await self.session.execute(select(UserPrefsRow))).scalars().all())


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    tables = [User, UserIdentity, UserPrefsRow, CardPhotoRow]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[t.__table__ for t in tables])  # pyright: ignore[reportAttributeAccessIssue]
    session = AsyncSession(engine, expire_on_commit=False)
    c = Ctx(TestClient(app), session)
    app.dependency_overrides[get_user_prefs_service] = lambda: UserPrefsService(UserPrefsRepository(session))
    app.dependency_overrides[get_optional_user] = lambda: c.viewer
    try:
        yield c
    finally:
        for p in (get_user_prefs_service, get_optional_user):
            app.dependency_overrides.pop(p, None)
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_empty_then_save_favorites_replaces(ctx: Ctx):
    me = await ctx.user()
    res = ctx.as_user(me).get(URL)
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json() == {"favorites": EMPTY, "card_looks": {}, "highlight_color": None, "updated_at": None}

    favs = {"menu": ["library", "garden", "library"], "works": [{"series": "천성경", "title": "천성경"}]}
    res = ctx.patch(me, {"favorites": favs})
    assert res.status_code == 200, res.text
    assert res.headers["cache-control"] == "private, no-store"
    assert res.json()["favorites"] == {
        "menu": ["library", "garden"],
        "works": [{"series": "천성경", "title": "천성경"}],
    }
    # source=user 는 통째로 바꾼다 — 빼면 빠진다
    res = ctx.patch(me, {"favorites": {"menu": ["garden"], "works": []}})
    assert res.json()["favorites"] == {"menu": ["garden"], "works": []}
    assert ctx.as_user(me).get(URL).json()["favorites"] == {"menu": ["garden"], "works": []}
    assert len(await ctx.rows()) == 1


@pytest.mark.asyncio
async def test_card_looks_merge_and_favorites_untouched(ctx: Ctx):
    me = await ctx.user()
    ctx.patch(me, {"favorites": {"menu": ["garden"], "works": []}})
    ctx.patch(me, {"card_looks": {CARD_A: LOOK}})
    res = ctx.patch(me, {"card_looks": {CARD_B: {"format": "story", "bg": "book", "src": "book"}}})
    body = res.json()
    assert body["favorites"]["menu"] == ["garden"]
    assert list(body["card_looks"]) == [CARD_A, CARD_B]
    # 다시 고른 카드는 맨 뒤(최근)로
    body = ctx.patch(me, {"card_looks": {CARD_A: {**LOOK, "bg": "field"}}}).json()
    assert list(body["card_looks"]) == [CARD_B, CARD_A] and body["card_looks"][CARD_A]["bg"] == "field"


@pytest.mark.asyncio
async def test_device_import_unions_favorites_and_keeps_server_looks(ctx: Ctx):
    me = await ctx.user()
    ctx.patch(
        me, {"favorites": {"menu": ["garden"], "works": [{"series": "A", "title": "가"}]}, "card_looks": {CARD_A: LOOK}}
    )
    res = ctx.patch(
        me,
        {
            "source": "device",
            "favorites": {
                "menu": ["library", "garden"],
                "works": [{"series": "A", "title": "다른 제목"}, {"series": "B", "title": "나"}],
            },
            "card_looks": {CARD_A: {"format": "story", "bg": "book", "src": "book"}, CARD_B: LOOK},
        },
    )
    body = res.json()
    assert body["favorites"] == {
        "menu": ["garden", "library"],
        "works": [{"series": "A", "title": "가"}, {"series": "B", "title": "나"}],
    }
    assert body["card_looks"] == {CARD_A: LOOK, CARD_B: LOOK}


@pytest.mark.asyncio
async def test_card_looks_keep_200_recent(ctx: Ctx):
    me = await ctx.user()
    first = {str(uuid.UUID(int=i)): LOOK for i in range(1, 201)}
    assert ctx.patch(me, {"card_looks": first}).status_code == 200
    body = ctx.patch(me, {"card_looks": {str(uuid.UUID(int=999)): LOOK}}).json()
    assert len(body["card_looks"]) == 200
    assert str(uuid.UUID(int=1)) not in body["card_looks"] and str(uuid.UUID(int=999)) in body["card_looks"]


@pytest.mark.asyncio
async def test_broken_stored_value_is_dropped_on_read(ctx: Ctx):
    me = await ctx.user()
    ctx.session.add(
        UserPrefsRow(
            user_id=me.id,
            prefs={
                "favorites": {"menu": "x"},
                "card_looks": {CARD_A: {"format": "square"}, "nope": LOOK, CARD_B: LOOK},
            },
        )
    )
    await ctx.session.commit()
    body = ctx.as_user(me).get(URL).json()
    assert body["favorites"] == EMPTY and body["card_looks"] == {CARD_B: LOOK}


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "body",
    [
        {"favorites": {"menu": ["Library"], "works": []}},
        {"favorites": {"menu": ["x" * 41], "works": []}},
        {"favorites": {"menu": [f"m{i}" for i in range(41)], "works": []}},
        {"favorites": {"menu": [], "works": [{"series": "", "title": "가"}]}},
        {"favorites": {"menu": [], "works": [{"series": f"s{i}", "title": "가"} for i in range(61)]}},
        {"card_looks": {CARD_A: {"format": "square", "bg": "lake", "src": "full"}}},
        {"card_looks": {CARD_A: {"format": "feed", "bg": "sea", "src": "full"}}},
        {"card_looks": {"not-uuid": LOOK}},
        {"card_looks": {str(uuid.UUID(int=i)): LOOK for i in range(1, 202)}},
        {"source": "guest"},
        {"highlight_color": 4},
        {"highlight_color": "2"},
        {"theme": "dark"},
        {"favorites": {"menu": [], "works": [], "extra": 1}},
        {"card_looks": {CARD_A: {**LOOK, "x": 1}}},
    ],
)
async def test_validation_422(ctx: Ctx, body: dict):
    me = await ctx.user()
    assert ctx.patch(me, body).status_code == 422
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_auth_and_csrf(ctx: Ctx):
    me = await ctx.user()
    assert ctx.as_user(None).get(URL).status_code == 401
    assert ctx.patch(None, {"favorites": EMPTY}).status_code == 401
    assert ctx.as_user(me).patch(URL, json={"favorites": EMPTY}).status_code == 403
    assert await ctx.rows() == []


@pytest.mark.asyncio
async def test_account_delete_purges_only_own(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    other_id = other.id
    ctx.patch(me, {"favorites": {"menu": ["garden"], "works": []}})
    ctx.patch(other, {"favorites": {"menu": ["garden"], "works": []}})
    await IdentityService(UserRepository(ctx.session)).delete_account(me, purgers=[UserPrefsRepository(ctx.session)])
    assert [r.user_id for r in await ctx.rows()] == [other_id]


@pytest.mark.asyncio
async def test_highlight_color_user_sets_device_only_fills_empty(ctx: Ctx):
    me = await ctx.user()
    ctx.patch(me, {"favorites": {"menu": ["garden"], "works": []}})
    # 기기 값 올리기: 서버에 색이 없으면 넣는다
    assert ctx.patch(me, {"source": "device", "highlight_color": 2}).json()["highlight_color"] == 2
    # 서버 값이 있으면 기기 값은 버린다
    assert ctx.patch(me, {"source": "device", "highlight_color": 3}).json()["highlight_color"] == 2
    # 사용자가 고르면 바꾼다. 다른 칸은 그대로
    body = ctx.patch(me, {"highlight_color": 3}).json()
    assert body["highlight_color"] == 3 and body["favorites"]["menu"] == ["garden"]
    # 색을 보내지 않은 PATCH 는 색을 건드리지 않는다
    assert ctx.patch(me, {"card_looks": {CARD_A: LOOK}}).json()["highlight_color"] == 3


@pytest.mark.asyncio
async def test_only_own_prefs(ctx: Ctx):
    me, other = await ctx.user(), await ctx.user()
    ctx.patch(other, {"favorites": {"menu": ["garden"], "works": []}, "highlight_color": 2})
    body = ctx.as_user(me).get(URL).json()
    assert body == {"favorites": EMPTY, "card_looks": {}, "highlight_color": None, "updated_at": None}
    ctx.patch(me, {"favorites": {"menu": ["library"], "works": []}})
    assert ctx.as_user(other).get(URL).json()["favorites"]["menu"] == ["garden"]


@pytest.mark.asyncio
async def test_card_photos(ctx: Ctx):
    path = "/hoondok/me/card-photos"

    def photo(color: str):
        buf = io.BytesIO()
        Image.new("RGB", (4, 4), color).save(buf, "JPEG", comment=b"location")
        return {"owner": str(me.id), "jpeg": base64.b64encode(buf.getvalue()).decode()}

    me, other = await ctx.user(), await ctx.user()
    assert ctx.as_user(None).get(path).status_code == 401
    client = ctx.as_user(me)
    assert client.post(path, json=photo("red")).status_code == 403
    assert client.post(path, json={"owner": str(me.id), "jpeg": "AAAA"}, headers=XHR).status_code == 422
    first = client.post(path, json=photo("red"), headers=XHR)
    assert first.status_code == 201
    assert b"location" not in base64.b64decode(first.json()["jpeg"])
    assert client.post(path, json=photo("blue"), headers=XHR).status_code == 201
    assert client.post(path, json=photo("green"), headers=XHR).status_code == 409
    url = path + "/" + first.json()["id"]
    assert ctx.as_user(other).get(path).json() == []
    assert client.post(path, json=photo("green"), headers=XHR).status_code == 403
    assert client.delete(url, headers=XHR).status_code == 204
    response = ctx.as_user(me).get(path)
    assert len(response.json()) == 2 and "no-store" in response.headers["cache-control"]
    assert client.delete(url, headers=XHR).status_code == 204
    assert client.post(path, json=photo("green"), headers=XHR).status_code == 201
    await IdentityService(UserRepository(ctx.session)).delete_account(me, purgers=[UserPrefsRepository(ctx.session)])
    assert not (await ctx.session.execute(select(CardPhotoRow))).all()
    # 로그인 확인을 지난 뒤 탈퇴가 끝난 업로드 — 사진이 다시 남지 않는다
    assert client.post(path, json=photo("red"), headers=XHR).status_code == 401
    assert not (await ctx.session.execute(select(CardPhotoRow))).all()
