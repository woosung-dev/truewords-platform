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


async def test_batch_calendar_is_atomic_and_preserves_other_scopes(client, monkeypatch):
    from app.core.errors import InvalidError
    from app.modules.hoondok.hero.repository import HeroRepository

    http, admin = client
    target = {"scope": "week", "day": "2028-02-29"}
    images = http.get(f"{BASE}/images").json()
    group = [i for i in images if i["scene"] == "작은 선착장"]
    assert {i["slot"] for i in group} == {"dawn", "day", "dusk", "night"}
    changes = [{"slot": i["slot"], "image": i["key"]} for i in group]

    def patch(items, scope="week"):
        return http.patch(
            f"{BASE}/calendar",
            headers=XHR,
            json={**target, "scope": scope, "changes": items},
        )

    def periods(month=2):
        return http.get(f"{BASE}/calendar?year=2028&month={month}").json()[-1][
            "periods"
        ]

    original = periods()
    assert patch([]).status_code == 422
    assert patch(changes[:1] * 2).status_code == 422
    assert patch([changes[0], {"slot": "night", "image": "unknown"}]).status_code == 404
    assert periods() == original
    assign = HeroRepository.assign

    async def fail_second(self, scope, slot, image):
        if slot == "day":
            raise InvalidError("두 번째 시간대 저장 실패")
        await assign(self, scope, slot, image)

    with monkeypatch.context() as m:
        m.setattr(HeroRepository, "assign", fail_second)
        assert patch(changes).status_code == 422
    assert periods() == original

    assert patch([{"slot": "night", "image": "1A-night"}], "date").status_code == 204
    assert patch(changes).status_code == 204
    assert [p["image"] for p in periods(3)] == [c["image"] for c in changes]
    assert periods()[-1]["image"] == "1A-night"
    assert patch([{"slot": "night", "image": None}], "date").status_code == 204
    assert periods()[-1]["image"] == "C1-night"
    assert patch([{"slot": "night", "image": None}]).status_code == 204
    assert periods()[-1]["image"] == original[-1]["default_image"]
    assert periods()[0]["image"] == "C1-dawn"
    assert (
        http.patch(f"{BASE}/calendar", json={**target, "changes": changes}).status_code
        == 403
    )
    admin["role"] = "viewer"
    assert patch(changes).status_code == 403
