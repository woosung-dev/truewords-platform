from datetime import date, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel

from app.core.common.database import get_async_session
from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.hoondok.hero.catalog import ART, BUNDLED
from app.modules.hoondok.hero.service import resolve

BASE = "/admin/hoondok/hero"
XHR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
async def client():
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[t]
                for t in (
                    "admin_audit_logs",
                    "hoondok_hero_uploads",
                    "hoondok_hero_overrides",
                )
            ],
        )
    session = async_sessionmaker(engine, expire_on_commit=False)

    async def db():
        async with session() as s:
            yield s

    admin = {"user_id": uuid4(), "email": settings.demo_admin_email, "role": "admin"}
    app.dependency_overrides[get_async_session] = db
    app.dependency_overrides[get_current_admin] = lambda: admin
    try:
        yield TestClient(app), admin
    finally:
        app.dependency_overrides.pop(get_current_admin)
        app.dependency_overrides.pop(get_async_session)
        await engine.dispose()


def test_all_weeks_have_four_images_and_solar_boundaries():
    keys = set()
    for month in (1, 4, 7, 10):
        for number in (1, 8, 15, 22, 29):
            day = resolve(date(2028, month, number), {})
            dawn, light, dusk, night = day.periods
            assert dawn.starts_at.hour == 5
            assert light.starts_at == day.sunrise_at + timedelta(minutes=30)
            assert dusk.starts_at == day.sunset_at - timedelta(minutes=30)
            assert night.starts_at == day.sunset_at + timedelta(hours=1)
            keys.update(p.image for p in day.periods)
    assert len(keys) == 80 and keys == set(BUNDLED)
    assert all((ART / f"{key}.webp").is_file() for key in keys)


async def test_upload_calendar_and_publication(client):
    http, admin = client
    today = http.get("/hoondok/hero/today").json()
    assert len(today["periods"]) == 4

    def calendar(month):
        return http.get(f"{BASE}/calendar?year=2028&month={month}").json()

    def post(blob):
        return http.post(
            f"{BASE}/images",
            headers=XHR,
            data={"title": "봄", "category": "계절"},
            files={"file": ("봄.webp", blob)},
        )

    def put(scope, image):
        return http.put(
            f"{BASE}/calendar",
            headers=XHR,
            json={"scope": scope, "day": "2028-02-29", "slot": "night", "image": image},
        )

    blob = (ART / "1A-day.webp").read_bytes()
    assert post(b"invalid").status_code == 422
    assert put("week", "../unknown").status_code == 404
    item = post(blob).json()
    assert item in http.get(f"{BASE}/images").json()
    url = "/hoondok/hero/images/" + item["key"]
    assert http.get(url).status_code == 404
    assert http.get("/admin" + url).headers["content-type"] == "image/webp"
    assert put("week", item["key"]).status_code == 204
    assert http.get(url).status_code == 200
    assert put("date", "1A-night").status_code == 204
    feb = calendar(2)
    assert len(feb) == 29
    assert feb[-1]["periods"][3]["image"] == "1A-night"
    assert feb[-1]["periods"][2]["source"] == "default"
    assert calendar(3)[-1]["periods"][3]["image"] == item["key"]
    assert calendar(4)[-1]["periods"][3]["source"] == "default"
    assert put("date", None).status_code == 204
    assert calendar(2)[-1]["periods"][3]["image"] == item["key"]
    assert put("week", None).status_code == 204
    assert http.get(url).status_code == 404
    assert http.put(f"{BASE}/calendar", json={}).status_code == 403
    admin["role"] = "viewer"
    assert post(blob).status_code == 403
    assert put("date", None).status_code == 403
