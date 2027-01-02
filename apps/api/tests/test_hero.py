from datetime import date, timedelta
from uuid import uuid4

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.database import get_async_session
from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.admin.models import AdminUser
from app.modules.hoondok.hero.catalog import ART, BUNDLED
from app.modules.hoondok.hero.service import resolve

BASE = "/admin/hoondok/hero"
XHR = {"X-Requested-With": "XMLHttpRequest"}


@pytest.fixture
async def client(admin_cookies):
    engine = create_async_engine("sqlite+aiosqlite://")
    async with engine.begin() as conn:
        await conn.exec_driver_sql("PRAGMA foreign_keys=ON")
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[t]
                for t in (
                    "admin_users",
                    "admin_audit_logs",
                    "hoondok_hero_uploads",
                    "hoondok_hero_prompts",
                    "hoondok_hero_sets",
                    "hoondok_hero_overrides",
                    "hoondok_hero_focus",
                )
            ],
        )
    session = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)

    async def db():
        async with session() as s:
            yield s

    user = AdminUser(email=settings.demo_admin_email, hashed_password="unused")
    async with session.begin() as s:
        s.add(user)
    admin = {"user_id": user.id, "email": user.email, "role": "admin"}
    app.dependency_overrides[get_async_session] = db
    app.dependency_overrides[get_current_admin] = lambda: admin
    try:
        yield TestClient(app, cookies=admin_cookies), admin
    finally:
        app.dependency_overrides.pop(get_current_admin)
        app.dependency_overrides.pop(get_async_session)
        await engine.dispose()


def test_all_weeks_have_four_images_and_solar_boundaries():
    keys = set()
    for month in (1, 4, 7, 10):
        for number in (1, 8, 15, 22, 29):
            day = resolve(date(2028, month, number), {}, {})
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


async def test_focus_follows_the_image_everywhere_it_is_scheduled(client):
    http, admin = client

    def put(*changes):
        return http.put(f"{BASE}/focus", headers=XHR, json={"changes": [{"image": i, "y": y} for i, y in changes]})

    def night(month):
        return http.get(f"{BASE}/calendar?year=2028&month={month}").json()[0]["periods"][3]

    default = night(1)["focus"]
    assert put(("1A-night", 101)).status_code == 422
    assert put(("1A-night", 10), ("1A-night", 20)).status_code == 422
    # 한 장이라도 없는 그림이면 아무것도 저장하지 않는다.
    assert put(("1A-night", 10), ("unknown", 20)).status_code == 404
    assert night(1)["focus"] == default
    assert put(("1A-night", 0), ("1A-day", 30)).status_code == 204
    assert night(1)["focus"] == night(2)["focus"] == 0
    assert night(4)["focus"] == default
    library = {i["key"]: i["focus"] for i in http.get(f"{BASE}/images").json()}
    assert (library["1A-night"], library["1A-day"], library["1A-dusk"]) == (0, 30, default)
    assert http.put(f"{BASE}/focus", json={"changes": []}).status_code == 403
    admin["role"] = "viewer"
    assert put(("1A-night", 50)).status_code == 403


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
        return http.get(f"{BASE}/calendar?year=2028&month={month}").json()[-1]["periods"]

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
    assert http.patch(f"{BASE}/calendar", json={**target, "changes": changes}).status_code == 403
    admin["role"] = "viewer"
    assert patch(changes).status_code == 403


async def test_hero_studio_lifecycle_keeps_schedule_private_until_assignment(client):
    http, admin = client
    prompt = dict(
        title="호숫가",
        style="색연필",
        scene="물가의 나무",
        composition="3:2 가로",
        dawn="안개",
        day="햇살",
        dusk="노을",
        night="달빛",
    )
    prompts, sets = f"{BASE}/prompts", f"{BASE}/sets"
    assert http.post(prompts, json=prompt).status_code == 403
    assert http.post(prompts, headers=XHR, json={**prompt, "style": " "}).status_code == 422
    saved = http.post(prompts, headers=XHR, json=prompt)
    assert saved.status_code == 201
    key = saved.json()["id"]
    assert http.get(prompts).json() == [{**prompt, "id": key, "method": "guided"}]
    prompt["style"] = "담채화"
    assert http.put(f"{prompts}/{key}", headers=XHR, json=prompt).json()["style"] == "담채화"
    pic = http.post(
        f"{BASE}/images",
        headers=XHR,
        data={"title": "달빛", "category": "여름"},
        files={"file": ("night.webp", (ART / "C1-night.webp").read_bytes())},
    ).json()["key"]
    body = dict(
        title="여름 호수",
        category="계절",
        prompt_id=key,
        dawn="C1-dawn",
        day="C1-day",
        dusk="C1-dusk",
        night=pic,
    )
    assert http.post(sets, headers=XHR, json={**body, "night": "missing"}).status_code == 404
    assert http.post(sets, headers=XHR, json={**body, "prompt_id": str(uuid4())}).status_code == 404
    assert http.post(sets, headers=XHR, json={**body, "dawn": ""}).status_code == 422
    created = http.post(sets, headers=XHR, json=body)
    assert created.status_code == 201
    set_key = created.json()["id"]
    assert http.get(sets).json() == [{**body, "id": set_key}]
    url = f"/hoondok/hero/images/{pic}"
    assert http.get(url).status_code == 404
    assert (
        http.patch(
            f"{BASE}/calendar",
            headers=XHR,
            json={
                "day": "2028-01-01",
                "scope": "date",
                "changes": [{"slot": s, "image": body[s]} for s in ("dawn", "day", "dusk", "night")],
            },
        ).status_code
        == 204
    )
    assert http.get(url).status_code == 200
    assert http.put(f"{sets}/{set_key}", headers=XHR, json={**body, "night": "1A-night"}).json()["night"] == "1A-night"
    admin["role"] = "viewer"
    for path, payload, row_id in [(prompts, prompt, key), (sets, body, set_key)]:
        assert http.get(path).status_code == 200
        assert http.post(path, headers=XHR, json=payload).status_code == 403
        assert http.put(f"{path}/{row_id}", headers=XHR, json=payload).status_code == 403
        assert http.delete(f"{path}/{row_id}", headers=XHR).status_code == 403
    admin["role"] = "admin"
    assert http.delete(f"{prompts}/{key}", headers=XHR).status_code == 204
    assert http.get(sets).json()[0]["prompt_id"] is None
    assert http.delete(f"{sets}/{set_key}", headers=XHR).status_code == 204
    assert http.delete(f"{sets}/{set_key}", headers=XHR).status_code == 404
    assert http.get(sets).json() == http.get(prompts).json() == []
    assert http.get(url).status_code == 200
    assert http.get(f"{BASE}/calendar?year=2028&month=1").json()[0]["periods"][3]["image"] == pic


async def test_prompt_methods_keep_independent_instructions(client):
    http, _ = client
    url = f"{BASE}/prompts"
    data = dict(
        title="화풍 조건",
        style="과슈",
        scene="",
        composition="",
        dawn="",
        day="",
        dusk="",
        night="",
    )

    def post(**updates):
        return http.post(url, headers=XHR, json={**data, **updates})

    assert post().status_code == 422
    assert post(method="style", scene="잘못된 장면").status_code == 422
    assert post(method="free", scene=" ").status_code == 422
    assert post(method="free", scene="네 장", night="밤").status_code == 422
    assert post(method="style").status_code == 201
    assert post(method="free", scene="한 장만 그려 주세요").status_code == 201
    assert {p["method"]: p["scene"] for p in http.get(url).json()} == {
        "style": "",
        "free": "한 장만 그려 주세요",
    }
