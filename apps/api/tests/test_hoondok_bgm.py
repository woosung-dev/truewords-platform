"""훈독 배경음 (API-HD-083~086) — 공개 범위·파일 검사·교체·삭제·감사 기록."""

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
from app.modules.hoondok.bgm.bgm_repository import BgmRepository
from app.modules.hoondok.bgm.bgm_router import get_bgm_service
from app.modules.hoondok.bgm.bgm_service import BgmService, read_audio
from app.modules.hoondok.bgm_models import BgmTrack

XHR = {"X-Requested-With": "XMLHttpRequest"}
MP3 = b"ID3\x04\x00\x00\x00\x00\x00\x00" + b"\xff\xfb\x90\x00" * 64
OGG = b"OggS" + b"\x00" * 60


def png() -> bytes:
    buf = io.BytesIO()
    Image.new("RGB", (8, 8), (200, 180, 140)).save(buf, "PNG")
    return buf.getvalue()


@pytest.fixture
async def ctx(tmp_path, admin_cookies):
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[BgmTrack.__table__, AdminAuditLog.__table__],  # pyright: ignore[reportAttributeAccessIssue]
        )
    session = AsyncSession(engine, expire_on_commit=False)
    app.dependency_overrides[get_bgm_service] = lambda: BgmService(BgmRepository(session), tmp_path)
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
    }
    client = TestClient(app, cookies=admin_cookies)
    client.session = session  # type: ignore[attr-defined]
    client.media = tmp_path  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        for provider in (get_bgm_service, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await session.close()
        await engine.dispose()


def upload(client: TestClient, title="깊은 예배의 강", audio=MP3, image=None, **form):
    return client.post(
        "/admin/hoondok/bgm/tracks",
        headers=XHR,
        data={"title": title, "description": "강물 소리와 잔잔한 화음", **form},
        files={
            "image": ("a.png", image or png(), "image/png"),
            "audio": ("a.mp3", audio, "audio/mpeg"),
        },
    )


def test_read_audio_sniffs_magic_bytes():
    assert read_audio(MP3) == ("audio/mpeg", "mp3")
    assert read_audio(OGG) == ("audio/ogg", "ogg")
    assert read_audio(b"\x00\x00\x00\x18ftypM4A ") == ("audio/mp4", "m4a")
    assert read_audio(b"RIFF\x00\x00\x00\x00WAVEfmt ") == ("audio/wav", "wav")


@pytest.mark.asyncio
async def test_upload_then_public_list_and_files(ctx: TestClient):
    created = upload(ctx)
    assert created.status_code == 201, created.text
    track = created.json()
    assert track["is_active"] is True and track["position"] == 0
    assert track["audio_url"].startswith(f"/api/backend/admin/hoondok/bgm/tracks/{track['id']}/audio?v=")

    items = ctx.get("/hoondok/bgm/tracks").json()["items"]
    assert [i["title"] for i in items] == ["깊은 예배의 강"]
    assert set(items[0]) == {"id", "title", "description", "image_url", "audio_url"}

    audio = ctx.get(f"/hoondok/bgm/tracks/{track['id']}/audio")
    assert audio.status_code == 200 and audio.content == MP3
    # 파일을 보내는 동안 커넥션을 쥐면 멈춘 수신자 15명이 전체 API 를 막는다
    assert not app.dependency_overrides[get_bgm_service]().repo.session.in_transaction()
    assert audio.headers["content-type"] == "audio/mpeg"
    assert "max-age" in audio.headers["cache-control"]
    ranged = ctx.get(f"/hoondok/bgm/tracks/{track['id']}/audio", headers={"Range": "bytes=0-9"})
    assert ranged.status_code == 206 and ranged.content == MP3[:10]
    assert ctx.get(f"/hoondok/bgm/tracks/{track['id']}/image").headers["content-type"] == "image/png"


@pytest.mark.asyncio
async def test_inactive_track_hidden_from_public_but_admin_sees(ctx: TestClient):
    track = upload(ctx, is_active="false").json()
    assert ctx.get("/hoondok/bgm/tracks").json()["items"] == []
    assert ctx.get(f"/hoondok/bgm/tracks/{track['id']}/audio").status_code == 404
    assert ctx.get(f"/admin/hoondok/bgm/tracks/{track['id']}/audio").status_code == 200
    assert len(ctx.get("/admin/hoondok/bgm/tracks").json()["items"]) == 1


@pytest.mark.asyncio
async def test_rejects_bad_files_and_leaves_nothing(ctx: TestClient):
    assert upload(ctx, audio=b"<html>not audio</html>").status_code == 422
    assert upload(ctx, image=b"not an image").status_code == 422
    assert upload(ctx, title="   ").status_code == 422
    assert list(ctx.media.iterdir()) == []  # type: ignore[attr-defined]
    assert ctx.get("/admin/hoondok/bgm/tracks").json()["items"] == []


@pytest.mark.asyncio
async def test_order_update_and_audit(ctx: TestClient):
    first = upload(ctx, title="평안이 머무는 자리").json()
    second = upload(ctx, title="말씀을 따라 한 걸음").json()
    assert second["position"] == 1
    res = ctx.patch(
        f"/admin/hoondok/bgm/tracks/{second['id']}",
        headers=XHR,
        json={"position": 0, "description": "새 설명"},
    )
    assert res.status_code == 200 and res.json()["description"] == "새 설명"
    ctx.patch(f"/admin/hoondok/bgm/tracks/{first['id']}", headers=XHR, json={"position": 1})
    titles = [i["title"] for i in ctx.get("/hoondok/bgm/tracks").json()["items"]]
    assert titles == ["말씀을 따라 한 걸음", "평안이 머무는 자리"]
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    actions = [a.action for a in (await session.execute(select(AdminAuditLog))).scalars().all()]
    assert actions.count("bgm_track.create") == 2 and actions.count("bgm_track.update") == 2


@pytest.mark.asyncio
async def test_replace_audio_changes_url_and_removes_old_file(ctx: TestClient):
    track = upload(ctx).json()
    before = {p.name for p in ctx.media.iterdir()}  # type: ignore[attr-defined]
    res = ctx.put(
        f"/admin/hoondok/bgm/tracks/{track['id']}/audio",
        headers=XHR,
        files={"file": ("b.ogg", OGG, "audio/ogg")},
    )
    assert res.status_code == 200
    assert res.json()["audio_url"] != track["audio_url"] and res.json()["audio_mime"] == "audio/ogg"
    after = {p.name for p in ctx.media.iterdir()}  # type: ignore[attr-defined]
    assert len(after) == 2 and len(before & after) == 1  # 그림은 그대로, 음원만 새 파일
    assert ctx.get(f"/hoondok/bgm/tracks/{track['id']}/audio").content == OGG


@pytest.mark.asyncio
async def test_delete_removes_files(ctx: TestClient):
    track = upload(ctx).json()
    assert ctx.delete(f"/admin/hoondok/bgm/tracks/{track['id']}", headers=XHR).status_code == 204
    assert list(ctx.media.iterdir()) == []  # type: ignore[attr-defined]
    assert ctx.delete(f"/admin/hoondok/bgm/tracks/{track['id']}", headers=XHR).status_code == 404


def test_admin_writes_need_csrf_header(ctx: TestClient):
    res = ctx.post(
        "/admin/hoondok/bgm/tracks",
        data={"title": "x"},
        files={
            "image": ("a.png", png(), "image/png"),
            "audio": ("a.mp3", MP3, "audio/mpeg"),
        },
    )
    assert res.status_code == 403
