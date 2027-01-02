"""말씀 서고 저작물 표지 그림 (API-HD-091·092, ENT-HD-027) — 형식·크기 검사, 교체·삭제, 서고 목록 응답."""

import io
import uuid

import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_journey_service, get_library_service
from app.modules.hoondok.media import MAX_IMAGE_BYTES
from app.modules.hoondok.models import ContentRight, SeriesCover
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.library_service import LibraryService

XHR = {"X-Requested-With": "XMLHttpRequest"}
COVER = "/admin/hoondok/content-rights/series/{}/cover"


def png(color=(120, 140, 160)) -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (12, 16), color).save(buf, "PNG")
    return buf.getvalue()


@pytest.fixture
async def ctx(tmp_path, admin_cookies):
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                ContentRight.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                SeriesCover.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                AdminAuditLog.__table__,  # pyright: ignore[reportAttributeAccessIssue]
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    library = LibraryRepository(session)
    journey = JourneyService(JourneyRepository(session), None, JeongseongRepository(session), library=library)  # pyright: ignore[reportArgumentType]
    app.dependency_overrides[get_library_service] = lambda: LibraryService(library, None, tmp_path)  # pyright: ignore[reportArgumentType]
    app.dependency_overrides[get_journey_service] = lambda: journey
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
    }
    for volume, series, status in (
        ("천성경.docx", "cheonseong_gyeong", "allowed"),
        ("원리강론.pdf", "wonri_gangron", "allowed"),
        ("평화경.pdf", "pyeonghwa_gyeong", "pending"),
    ):
        session.add(
            ContentRight(volume=volume, work_title=volume, book_series=series, status=status, scope_full_text=True)
        )
    await session.commit()
    client = TestClient(app, cookies=admin_cookies)
    client.session = session  # type: ignore[attr-defined]
    client.media = tmp_path  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        for provider in (get_library_service, get_journey_service, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await session.close()
        await engine.dispose()


def put_cover(client: TestClient, series: str, blob: bytes, name="c.png", mime="image/png"):
    return client.put(COVER.format(series), headers=XHR, files={"file": (name, blob, mime)})


def works(client: TestClient) -> dict[str, dict]:
    res = client.get("/hoondok/library")
    assert res.status_code == 200
    return {w["series"]: w for w in res.json()["works"]}


async def test_library_works_cover_url_is_null_without_cover(ctx: TestClient):
    assert {s: w["cover_url"] for s, w in works(ctx).items()} == {
        "cheonseong_gyeong": None,
        "wonri_gangron": None,
    }


async def test_upload_shows_in_library_and_serves_file(ctx: TestClient):
    res = put_cover(ctx, "cheonseong_gyeong", png())
    assert res.status_code == 200
    admin_url = res.json()["cover_url"]
    assert admin_url.startswith("/api/backend/admin/hoondok/content-rights/series/cheonseong_gyeong/cover?v=")

    listed = works(ctx)
    url = listed["cheonseong_gyeong"]["cover_url"]
    assert url.startswith("/api/backend/hoondok/library/cheonseong_gyeong/cover?v=")
    assert listed["wonri_gangron"]["cover_url"] is None

    public = ctx.get(url.removeprefix("/api/backend"))
    assert public.status_code == 200
    assert not app.dependency_overrides[
        get_admin_service
    ]().repo.session.in_transaction()  # 파일을 보내는 동안 커넥션을 쥐지 않는다
    assert public.headers["content-type"] == "image/png"
    assert "max-age" in public.headers["cache-control"]
    assert public.content == png()

    summary = {i["series"]: i for i in ctx.get("/admin/hoondok/content-rights/series").json()["items"]}
    assert summary["cheonseong_gyeong"]["cover_url"] == admin_url
    assert summary["pyeonghwa_gyeong"]["cover_url"] is None

    logs = (await ctx.session.execute(select(AdminAuditLog))).scalars().all()  # type: ignore[attr-defined]
    assert [log.action for log in logs] == ["series_cover.replace"]
    assert logs[0].changes["book_series"] == "cheonseong_gyeong"


async def test_replace_changes_url_and_removes_old_file(ctx: TestClient):
    first = put_cover(ctx, "cheonseong_gyeong", png()).json()["cover_url"]
    second = put_cover(ctx, "cheonseong_gyeong", png((10, 20, 30))).json()["cover_url"]
    assert first != second
    assert len(list(ctx.media.iterdir())) == 1  # type: ignore[attr-defined]


async def test_delete_returns_null_and_falls_back_to_text_cover(ctx: TestClient):
    url = put_cover(ctx, "cheonseong_gyeong", png()).json()["cover_url"]
    res = ctx.delete(COVER.format("cheonseong_gyeong"), headers=XHR)
    assert res.status_code == 200
    assert res.json() == {"series": "cheonseong_gyeong", "cover_url": None}
    assert works(ctx)["cheonseong_gyeong"]["cover_url"] is None
    assert list(ctx.media.iterdir()) == []  # type: ignore[attr-defined]
    assert ctx.get(url.removeprefix("/api/backend")).status_code == 404
    # 표지가 없어도 같은 응답(멱등)
    assert ctx.delete(COVER.format("cheonseong_gyeong"), headers=XHR).json()["cover_url"] is None


@pytest.mark.parametrize(
    ("blob", "name", "mime", "code"),
    [
        (b"GIF89a" + b"\x00" * 64, "a.gif", "image/gif", 422),
        (b"not an image", "a.png", "image/png", 422),
        (b"\x89PNG" + b"\x00" * (MAX_IMAGE_BYTES + 1), "big.png", "image/png", 413),
    ],
)
async def test_rejects_wrong_format_and_oversize(ctx: TestClient, blob, name, mime, code):
    res = put_cover(ctx, "cheonseong_gyeong", blob, name, mime)
    assert res.status_code == code
    assert list(ctx.media.iterdir()) == []  # type: ignore[attr-defined]
    assert works(ctx)["cheonseong_gyeong"]["cover_url"] is None


async def test_unknown_series_404_and_hidden_series_not_public(ctx: TestClient):
    assert put_cover(ctx, "no_such_series", png()).status_code == 404
    # 대기(pending)뿐인 시리즈는 관리자가 미리 올릴 수 있지만 공개 주소는 404다
    url = put_cover(ctx, "pyeonghwa_gyeong", png()).json()["cover_url"]
    assert ctx.get(url.removeprefix("/api/backend")).status_code == 200
    assert ctx.get("/hoondok/library/pyeonghwa_gyeong/cover").status_code == 404


def test_cover_writes_require_csrf_header(ctx: TestClient):
    res = ctx.put(COVER.format("cheonseong_gyeong"), files={"file": ("c.png", png(), "image/png")})
    assert res.status_code == 403
    assert ctx.delete(COVER.format("cheonseong_gyeong")).status_code == 403
