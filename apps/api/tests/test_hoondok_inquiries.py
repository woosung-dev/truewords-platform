import uuid
from base64 import b64encode, b64decode
from io import BytesIO
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from app.core.common.database import get_async_session
from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.hoondok.inquiries.router import limiter

PATH = "/hoondok/inquiries"
ADMIN = "/admin" + PATH
XHR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
async def session_factory():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool)
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[name]
                for name in ["hoondok_inquiries", AdminAuditLog.__tablename__]
            ],
        )
    factory = async_sessionmaker(engine, expire_on_commit=False)

    async def session():
        async with factory() as db:
            yield db

    app.dependency_overrides[get_async_session] = session
    limiter.reset()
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
        assert len(events) == 2 and all(
            "홈 버튼 위치" not in str(e.changes) for e in events
        )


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
