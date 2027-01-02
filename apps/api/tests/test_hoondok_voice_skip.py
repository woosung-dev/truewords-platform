"""낭독 제외 항목 관리 (ENT-HD-043·044, API-HD-157~164) — 책별 설정, 달라지는 곳, 검증, 감사, 마이그레이션."""

import importlib.util
import logging
import uuid
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, inspect, text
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
from app.modules.hoondok.dependencies import get_voice_skip_service
from app.modules.hoondok.models import ContentRight, voice_skip_items
from app.modules.hoondok.voice_skip.corpus import CorpusCache
from app.modules.hoondok.voice_skip.voice_skip_repository import VoiceSkipRepository
from app.modules.hoondok.voice_skip.voice_skip_service import VoiceSkipService
from app.modules.qdrant import QdrantPoint, RawQdrantClient

XHR = {"X-Requested-With": "XMLHttpRequest"}
PATH = "/admin/hoondok/voice-skip"
SOURCE = r"\([^()]*\d-\s*\d[^()]*\)"
BOOKS = {
    "가.pdf": [
        "하나님은 부모이십니다. (12-34, 1959.1.2)\n\n참사랑(眞愛)의 근원입니다. (140-316, 86.2.14, p.",
        "89) 다음 말씀입니다.",
    ],
    "나.pdf": ["책을 폅니다.\n\n(56-78, 1960.1.1)\n\n124"],
    "숨긴 책.pdf": ["(1-2)"],
}


class FakeQdrant(RawQdrantClient):
    """volume 으로 거른 청크만 돌려준다."""

    async def scroll(self, collection_name, *, scroll_filter=None, limit=1000, offset=None, **_):
        assert scroll_filter is not None
        volume = scroll_filter["must"][0]["match"]["value"]
        points = [
            QdrantPoint(f"{volume}{i}", 0.0, {"volume": volume, "chunk_index": i, "text": chunk})
            for i, chunk in enumerate(BOOKS[volume])
        ]
        return points, None


class Ctx:
    client: TestClient
    session: AsyncSession
    repo: VoiceSkipRepository
    source_id: str


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    names = ["content_rights", "admin_audit_logs", "hoondok_voice_skip_items", "hoondok_voice_skip_volumes"]
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[SQLModel.metadata.tables[n] for n in names])
    c = Ctx()
    c.session = AsyncSession(engine, expire_on_commit=False)
    c.repo = VoiceSkipRepository(c.session)
    c.source_id = str(uuid.uuid4())
    await c.session.execute(
        voice_skip_items.insert().values(
            id=uuid.UUID(c.source_id), name="출처", patterns=[SOURCE], is_builtin=True, sort_order=0
        )
    )
    for volume in BOOKS:
        c.session.add(
            ContentRight(
                volume=volume, work_title=volume[:-4], status="allowed", scope_full_text=not volume.startswith("숨긴")
            )
        )
    await c.session.commit()
    service = VoiceSkipService(c.repo, FakeQdrant(base_url="http://test"), CorpusCache())
    app.dependency_overrides[get_voice_skip_service] = lambda: service
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(c.session))
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
        "role": "admin",
    }
    c.client = TestClient(app)
    try:
        yield c
    finally:
        for provider in (get_voice_skip_service, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await c.session.close()
        await engine.dispose()


def _skip(c: Ctx, volume: str, *item_ids: str) -> None:
    res = c.client.put(f"{PATH}/book", json={"volume": volume, "skip_item_ids": list(item_ids)}, headers=XHR)
    assert res.status_code == 200, res.text


@pytest.mark.asyncio
async def test_every_book_reads_everything_until_it_is_saved(ctx):
    overview = ctx.client.get(PATH).json()
    assert [b["title"] for b in overview["books"]] == ["가", "나"]  # 원문을 공개한 책만
    assert all(b["skip_item_ids"] == [] for b in overview["books"])
    assert await ctx.repo.patterns_of("가.pdf") == []

    _skip(ctx, "가.pdf", ctx.source_id)
    assert await ctx.repo.patterns_of("가.pdf") == [SOURCE]
    assert await ctx.repo.patterns_of("나.pdf") == []

    _skip(ctx, "가.pdf")  # 다시 모두 읽기
    assert await ctx.repo.patterns_of("가.pdf") == []


@pytest.mark.asyncio
async def test_counts_and_book_examples(ctx):
    # 두 청크에 걸친 출처도 한 곳으로 센다
    assert ctx.client.get(f"{PATH}/counts").json() == {"items": [{"item_id": ctx.source_id, "count": 3}]}
    [item] = ctx.client.get(f"{PATH}/book", params={"volume": "가.pdf"}).json()["items"]
    assert item["count"] == 2
    assert item["example"] == {
        "before": "하나님은 부모이십니다. ",
        "skipped": "(12-34, 1959.1.2)",
        "after": "",  # 같은 문단 글만 — 옆 문단은 붙이지 않는다
    }
    assert ctx.client.get(f"{PATH}/book", params={"volume": "숨긴 책.pdf"}).status_code == 404


@pytest.mark.asyncio
async def test_preview_tells_what_changes_and_saves_nothing(ctx):
    _skip(ctx, "나.pdf", ctx.source_id)
    body = {"item_id": ctx.source_id, "patterns": [r"\(140[^()]*\)", r"^\d{2,3}$"]}
    preview = ctx.client.post(f"{PATH}/preview", json=body, headers=XHR).json()
    assert [p["count"] for p in preview["patterns"]] == [1, 1]
    assert preview["patterns"][0]["example"]["skipped"] == "(140-316, 86.2.14, p. 89)"
    # 안 읽는 책이 먼저다 — 저장하면 바로 소리가 달라진다
    assert [(b["title"], b["is_skipping"], b["added"], b["removed"]) for b in preview["books"]] == [
        ("나", True, 1, 1),
        ("가", False, 0, 1),
    ]
    [number] = preview["books"][0]["added_examples"]
    assert number["skipped"] == "124"
    assert number["before"].endswith("(56-78, 1960.1.1)\n")  # 한 줄이 통째로 걸리면 앞뒤 문단을 붙인다
    assert await ctx.repo.patterns_of("나.pdf") == [SOURCE]


@pytest.mark.asyncio
async def test_preview_leaves_out_letters_another_item_already_skips(ctx):
    created = ctx.client.post(f"{PATH}/items", json={"name": "빈 항목", "patterns": ["없는 글"]}, headers=XHR).json()
    _skip(ctx, "나.pdf", ctx.source_id, created["id"])
    preview = ctx.client.post(
        f"{PATH}/preview", json={"item_id": created["id"], "patterns": [r"\(56[^()]*\)"]}, headers=XHR
    ).json()
    assert preview["patterns"][0]["count"] == 1
    assert preview["books"] == []


@pytest.mark.asyncio
async def test_unusable_patterns_are_reported_and_refused(ctx):
    patterns = ["(", r"[^()]"]
    preview = ctx.client.post(f"{PATH}/preview", json={"patterns": patterns}, headers=XHR).json()
    assert preview["patterns"][0]["error"] == "invalid"
    assert preview["books"] == []
    res = ctx.client.post(f"{PATH}/items", json={"name": "새 항목", "patterns": patterns}, headers=XHR)
    assert res.status_code == 422
    assert len(ctx.client.get(PATH).json()["items"]) == 1


@pytest.mark.asyncio
async def test_saved_pattern_that_became_too_broad_does_not_block_the_screens(ctx, monkeypatch, caplog):
    # 저장한 뒤 책이 늘어 "출처" 식만 상한을 넘은 상황. 책마다 한 곳뿐인 "쪽 번호" 는 그대로 센다.
    monkeypatch.setattr("app.modules.hoondok.voice_skip.corpus.MAX_HITS", 1)
    page = ctx.client.post(f"{PATH}/items", json={"name": "쪽 번호", "patterns": [r"^\d{3}$"]}, headers=XHR).json()
    _skip(ctx, "나.pdf", ctx.source_id, page["id"])
    client = TestClient(app, raise_server_exceptions=False)

    def preview(item_id: str, pattern: str):
        return client.post(f"{PATH}/preview", json={"item_id": item_id, "patterns": [pattern]}, headers=XHR)

    with caplog.at_level(logging.WARNING, logger="app.modules.hoondok.voice_skip.corpus"):
        counts = client.get(f"{PATH}/counts")
        book = client.get(f"{PATH}/book", params={"volume": "나.pdf"})
        narrowed = preview(ctx.source_id, r"\(140[^()]*\)")  # 문제의 식을 좁힌다
        other = preview(page["id"], r"\(56[^()]*\)")  # 같은 책에서 안 읽는 다른 항목을 고친다
    assert [res.status_code for res in (counts, book, narrowed, other)] == [200, 200, 200, 200]

    assert [(i["item_id"], i["count"]) for i in counts.json()["items"]] == [(ctx.source_id, 0), (page["id"], 1)]
    assert [(i["item_id"], i["count"]) for i in book.json()["items"]] == [(ctx.source_id, 0), (page["id"], 1)]
    assert [(b["title"], b["added"], b["removed"]) for b in narrowed.json()["books"]] == [("가", 1, 0)]
    assert [(b["title"], b["added"], b["removed"]) for b in other.json()["books"]] == [("나", 1, 1)]
    # 책·항목마다 되풀이하지 않고 처음 한 번만 남긴다
    assert len([r for r in caplog.records if r.name == "app.modules.hoondok.voice_skip.corpus"]) == 1

    # 새로 쓰는 식은 지금처럼 알려 주고 저장을 막는다
    assert preview(ctx.source_id, SOURCE).json()["patterns"][0]["error"] == "too_broad"
    body = {"name": "출처", "patterns": [SOURCE]}
    assert client.put(f"{PATH}/items/{ctx.source_id}", json=body, headers=XHR).status_code == 422


@pytest.mark.asyncio
async def test_item_lifecycle_and_audit(ctx):
    created = ctx.client.post(f"{PATH}/items", json={"name": " 한자 ", "patterns": [r"\([一-龥]+\)"]}, headers=XHR)
    assert created.status_code == 201
    item = created.json()
    assert (item["name"], item["is_builtin"]) == ("한자", False)
    same = {"name": "한자", "patterns": ["가"]}
    assert ctx.client.post(f"{PATH}/items", json=same, headers=XHR).status_code == 409
    assert ctx.client.put(f"{PATH}/items/{ctx.source_id}", json=same, headers=XHR).status_code == 409

    # 고친 식은 이 항목을 안 읽는 책에 바로 적용된다
    _skip(ctx, "가.pdf", item["id"])
    changed = {"name": "괄호 속 한자", "patterns": ["眞愛"]}
    assert ctx.client.put(f"{PATH}/items/{item['id']}", json=changed, headers=XHR).json()["name"] == "괄호 속 한자"
    assert await ctx.repo.patterns_of("가.pdf") == ["眞愛"]

    assert ctx.client.delete(f"{PATH}/items/{ctx.source_id}", headers=XHR).status_code == 409  # 처음부터 있던 항목
    assert ctx.client.delete(f"{PATH}/items/{item['id']}", headers=XHR).status_code == 204
    assert await ctx.repo.patterns_of("가.pdf") == []
    assert ctx.client.delete(f"{PATH}/items/{item['id']}", headers=XHR).status_code == 404

    logs = (await ctx.session.execute(select(AdminAuditLog))).scalars().all()
    assert [log.action for log in logs] == [
        "voice_skip.create",
        "voice_skip.book",
        "voice_skip.update",
        "voice_skip.delete",
    ]
    assert logs[1].changes == {"volume": "가.pdf", "skip": ["한자"]}
    assert logs[2].changes["before"]["patterns"] == [r"\([一-龥]+\)"]


@pytest.mark.asyncio
async def test_writes_need_csrf_header_and_known_items(ctx):
    body = {"volume": "가.pdf", "skip_item_ids": [ctx.source_id]}
    assert ctx.client.put(f"{PATH}/book", json=body).status_code == 403
    assert ctx.client.post(f"{PATH}/items", json={"name": "가", "patterns": ["가"]}).status_code == 403
    unknown = {**body, "skip_item_ids": [str(uuid.uuid4())]}
    assert ctx.client.put(f"{PATH}/book", json=unknown, headers=XHR).status_code == 422
    hidden = {**body, "volume": "숨긴 책.pdf"}
    assert ctx.client.put(f"{PATH}/book", json=hidden, headers=XHR).status_code == 404


def test_migration_seeds_eight_items_and_no_book_settings(monkeypatch):
    path = Path(__file__).parents[1] / "alembic/versions/d8f3b61c2a95_add_hoondok_voice_skip.py"
    spec = importlib.util.spec_from_file_location("voice_skip_migration", path)
    assert spec is not None and spec.loader is not None
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)
    engine = create_engine("sqlite://")
    with engine.begin() as conn:
        monkeypatch.setattr(migration, "op", Operations(MigrationContext.configure(conn)))
        migration.upgrade()
        names = conn.execute(text("select name from hoondok_voice_skip_items order by sort_order")).scalars().all()
        assert names[:3] == ["출처", "쪽마다 찍힌 제목", "쪽 번호"]
        assert len(names) == 8
        assert conn.execute(text("select count(*) from hoondok_voice_skip_volumes")).scalar() == 0
        migration.downgrade()
        assert inspect(conn).get_table_names() == []
