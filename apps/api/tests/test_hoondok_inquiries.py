import uuid
from base64 import b64decode, b64encode
from io import BytesIO
from unittest.mock import patch

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.database import get_async_session
from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.hoondok.inquiries.repository import Inquiry
from app.modules.hoondok.inquiries.router import limiter, photo_limiter
from app.modules.hoondok.inquiries.service import clean_image
from app.modules.hoondok.user_prefs.card_photos import clean_photo

PATH = "/hoondok/inquiries"
ADMIN = "/admin" + PATH
XHR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
async def session_factory():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[SQLModel.metadata.tables[name] for name in ["hoondok_inquiries", AdminAuditLog.__tablename__]],
        )
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def session():
        async with factory() as db:
            yield db

    app.dependency_overrides[get_async_session] = session
    limiter.reset()
    photo_limiter.reset()
    try:
        yield factory
    finally:
        app.dependency_overrides.pop(get_async_session, None)
        app.dependency_overrides.pop(get_current_admin, None)
        limiter.reset()
        await engine.dispose()


async def test_inquiry_privacy_and_processing(session_factory):
    client = TestClient(app)
    img = BytesIO()
    Image.new("RGB", (16, 12)).save(img, format="JPEG")
    body = {
        "kind": "problem",
        "message": "홈 버튼 위치",
        "image": b64encode(img.getvalue() + b"hidden").decode(),
    }
    assert client.post(PATH, json=body).status_code == 403
    post = client.post(PATH, json=body, headers=XHR)
    assert post.status_code == 201, post.text
    assert set(post.json()) == {"id"}
    url = ADMIN + "/" + post.json()["id"]
    assert client.get(url).status_code in (401, 403)
    actor = {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
        "role": "viewer",
    }
    app.dependency_overrides[get_current_admin] = lambda: actor
    assert client.get(ADMIN).status_code == 403
    assert client.get(url).status_code == 403
    assert client.delete(url, headers=XHR).status_code == 403
    actor["role"] = "admin"
    page = client.get(ADMIN)
    assert page.status_code == 200, page.text
    assert "image" not in page.json()["items"][0]
    detail = client.get(url)
    assert "no-store" in detail.headers["cache-control"]
    assert detail.json()["message"] == body["message"]
    assert b"hidden" not in b64decode(detail.json()["image"])
    assert client.patch(url, json={"resolved": True}, headers=XHR).status_code == 204
    assert client.get(url).json()["resolved"]
    assert client.delete(url, headers=XHR).status_code == 204
    assert client.get(url).status_code == 404
    async with session_factory() as db:
        events = (await db.execute(select(AdminAuditLog))).scalars().all()
        assert len(events) == 2 and all("홈 버튼 위치" not in str(e.changes) for e in events)


async def test_invalid_inquiries(session_factory):
    client = TestClient(app)
    for update in (
        {"message": "  "},
        {"image": "not-image"},
        {"kind": "other"},
        {"message": "가" * 1001},
    ):
        assert (
            client.post(
                PATH,
                json={"kind": "question", "message": "질문", **update},
                headers=XHR,
            ).status_code
            == 422
        )


async def test_unknown_keys_are_refused_before_checking_each_one(session_factory):
    """모르는 키마다 오류를 만들면 1.5MB 본문 하나가 워커를 수백 ms 멈춘다 — 오류 1건으로 끝낸다."""
    body = {"kind": "question", "message": "질문", **{f"k{i}": 0 for i in range(1000)}}
    res = TestClient(app).post(PATH, json=body, headers=XHR)
    assert res.status_code == 422 and len(res.json()["detail"]) == 1


async def test_photos_stop_at_the_storage_budget_but_text_still_works(session_factory, monkeypatch):
    """익명으로 사진만 계속 보내 디스크를 채우지 못한다. 예산이 차도 글 문의는 받는다."""
    img = BytesIO()
    Image.new("RGB", (16, 12)).save(img, format="JPEG")
    body = {"kind": "problem", "message": "사진", "image": b64encode(img.getvalue()).decode()}
    monkeypatch.setattr("app.modules.hoondok.inquiries.service.MAX_STORED_PHOTO_BYTES", 1)
    client = TestClient(app)
    assert client.post(PATH, json=body, headers=XHR).status_code == 201
    refused = client.post(PATH, json=body, headers=XHR)
    assert refused.status_code == 503 and "사진" in refused.json()["detail"]
    assert client.post(PATH, json={**body, "image": None}, headers=XHR).status_code == 201
    async with session_factory() as db:
        assert len((await db.execute(select(Inquiry))).scalars().all()) == 2


async def test_one_address_cannot_use_up_the_photo_budget_of_everyone(session_factory):
    img = BytesIO()
    Image.new("RGB", (16, 12)).save(img, format="JPEG")
    body = {"kind": "problem", "message": "사진", "image": b64encode(img.getvalue()).decode()}
    client = TestClient(app)

    def send(ip: str, **update: object) -> int:
        limiter.reset()  # 분당 5회 제한은 기다리면 풀린다 — 하루 사진 수만 본다
        return client.post(PATH, json={**body, **update}, headers={**XHR, "X-Forwarded-For": ip}).status_code

    assert [send("203.0.113.1") for _ in range(31)] == [201] * 30 + [503]
    assert send("203.0.113.1", image=None) == 201  # 글은 계속 받는다
    assert send("203.0.113.2") == 201  # 다른 주소는 그대로 쓴다


def _jpeg_with_scans(scans: int) -> bytes:
    """progressive JPEG 의 마지막 스캔을 반복해 스캔 수만 늘린 파일."""
    out = BytesIO()
    Image.effect_noise((64, 64), 40).convert("RGB").save(out, format="JPEG", progressive=True)
    raw = out.getvalue()
    last = raw.rindex(b"\xff\xda")
    head, scan = raw[:last], raw[last:-2]
    return head + scan * (scans - head.count(b"\xff\xda")) + b"\xff\xd9"


@pytest.mark.parametrize("clean", [clean_image, clean_photo])
def test_jpeg_with_too_many_scans_is_rejected_before_decode(clean):
    """52KB 파일 하나가 디코드에 10초 넘게 걸렸다 — 보통 progressive(10스캔 안팎)는 그대로 받는다."""
    assert clean(b64encode(_jpeg_with_scans(10)).decode())
    crafted = b64encode(_jpeg_with_scans(400)).decode()
    with patch.object(Image.Image, "convert", side_effect=AssertionError("디코드하면 안 된다")):
        with pytest.raises(HTTPException) as error:
            clean(crafted)
    assert error.value.status_code == 422
