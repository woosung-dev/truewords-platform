"""서고 분류 (ENT-HD-041·042, API-HD-148~151) — 관리자 쓰기 권한·CSRF·검증·감사, API-HD-014 의 분류 표시."""

import importlib.util
import os
import uuid
from datetime import UTC, datetime
from pathlib import Path

import pytest
from alembic.migration import MigrationContext
from alembic.operations import Operations
from fastapi.testclient import TestClient
from sqlalchemy import create_engine, event, insert, inspect
from sqlalchemy import text as sql
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col, select

from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import (
    get_journey_service,
    get_library_category_admin_service,
)
from app.modules.hoondok.library_categories.library_categories_repository import (
    LibraryCategoryRepository,
)
from app.modules.hoondok.library_categories.library_categories_service import (
    LibraryCategoryAdminService,
)
from app.modules.hoondok.library_category_models import (
    LibraryCategory,
    LibraryCategorySeries,
)
from app.modules.hoondok.models import ContentRight, SeriesCover
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_repository import LibraryRepository

XHR = {"X-Requested-With": "XMLHttpRequest"}
PATH = "/admin/hoondok/library-categories"


class Ctx:
    client: TestClient
    session: AsyncSession
    role: str


@pytest.fixture
async def ctx():
    engine = create_async_engine(
        "sqlite+aiosqlite://",
        poolclass=StaticPool,
        connect_args={"check_same_thread": False},
    )
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                ContentRight.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                SeriesCover.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                AdminAuditLog.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                LibraryCategory.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                LibraryCategorySeries.__table__,  # pyright: ignore[reportAttributeAccessIssue]
            ],
        )
    c = Ctx()
    c.session = AsyncSession(engine, expire_on_commit=False)
    c.role = "admin"
    categories = LibraryCategoryRepository(c.session)
    journey = JourneyService(
        JourneyRepository(c.session),
        None,  # pyright: ignore[reportArgumentType] — 서고 목록은 Qdrant 를 쓰지 않는다
        JeongseongRepository(c.session),
        library=LibraryRepository(c.session),
        categories=categories,
    )
    app.dependency_overrides[get_journey_service] = lambda: journey
    app.dependency_overrides[get_library_category_admin_service] = lambda: (
        LibraryCategoryAdminService(categories)
    )
    app.dependency_overrides[get_admin_service] = lambda: AdminService(
        AdminRepository(c.session)
    )
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "email": settings.demo_admin_email,
        "role": c.role,
    }
    c.client = TestClient(app)
    try:
        yield c
    finally:
        for provider in (
            get_journey_service,
            get_library_category_admin_service,
            get_admin_service,
            get_current_admin,
        ):
            app.dependency_overrides.pop(provider, None)
        await c.session.close()
        await engine.dispose()


async def _add_right(c: Ctx, volume: str, series: str) -> None:
    c.session.add(
        ContentRight(
            volume=volume,
            work_title=volume,
            status="allowed",
            scope_search=True,
            book_series=series,
        )
    )
    await c.session.commit()


def _create(c: Ctx, **body) -> dict:
    res = c.client.post(PATH, json=body, headers=XHR)
    assert res.status_code == 201, res.text
    return res.json()


async def _audit_actions(c: Ctx) -> list[str]:
    result = await c.session.execute(
        select(AdminAuditLog.action).order_by(col(AdminAuditLog.created_at))
    )
    return list(result.scalars().all())


# --- 관리자 (API-HD-148~151) ----------------------------------------------------


@pytest.mark.asyncio
async def test_create_list_and_series_options(ctx: Ctx):
    first = _create(ctx, name="말씀선집", series_keys=["father_anthology"])
    second = _create(
        ctx, name=" 경전 ", series_keys=["pyeonghwa_gyeong", "cheonseong_gyeong"]
    )
    assert (
        first["sort_order"] == 0 and second["sort_order"] == 1
    )  # 맨 뒤 순서로 들어간다
    assert second["name"] == "경전" and second["is_visible"] is True
    assert second["series_keys"] == [
        "pyeonghwa_gyeong",
        "cheonseong_gyeong",
    ]  # 보낸 순서가 분류 안 순서

    ctx.role = "viewer"  # 읽기는 viewer 도 된다
    body = ctx.client.get(PATH).json()
    assert [i["name"] for i in body["items"]] == ["말씀선집", "경전"]
    options = {o["series_key"]: o["title"] for o in body["series_options"]}
    assert options["cheonseong_gyeong"] == "천성경" and "father_anthology" in options
    assert await _audit_actions(ctx) == [
        "library_category.create",
        "library_category.create",
    ]


@pytest.mark.asyncio
async def test_viewer_cannot_write(ctx: Ctx):
    created = _create(ctx, name="경전")
    ctx.role = "viewer"
    assert (
        ctx.client.post(PATH, json={"name": "새 분류"}, headers=XHR).status_code == 403
    )
    assert (
        ctx.client.patch(
            f"{PATH}/{created['id']}", json={"name": "바꿈"}, headers=XHR
        ).status_code
        == 403
    )
    assert ctx.client.delete(f"{PATH}/{created['id']}", headers=XHR).status_code == 403
    assert await _audit_actions(ctx) == ["library_category.create"]


@pytest.mark.asyncio
async def test_write_without_csrf_header_is_403(ctx: Ctx):
    assert ctx.client.post(PATH, json={"name": "경전"}).status_code == 403
    created = _create(ctx, name="경전")
    assert (
        ctx.client.patch(f"{PATH}/{created['id']}", json={"name": "바꿈"}).status_code
        == 403
    )
    assert ctx.client.delete(f"{PATH}/{created['id']}").status_code == 403
    assert ctx.client.get(PATH).json()["items"][0]["name"] == "경전"


@pytest.mark.asyncio
async def test_unknown_or_duplicate_series_is_422(ctx: Ctx):
    assert (
        ctx.client.post(
            PATH, json={"name": "경전", "series_keys": ["no_such_series"]}, headers=XHR
        ).status_code
        == 422
    )
    dup = {"name": "경전", "series_keys": ["cheonseong_gyeong", "cheonseong_gyeong"]}
    assert ctx.client.post(PATH, json=dup, headers=XHR).status_code == 422
    created = _create(ctx, name="경전")
    res = ctx.client.patch(
        f"{PATH}/{created['id']}", json={"series_keys": ["no_such_series"]}, headers=XHR
    )
    assert res.status_code == 422
    # 필수 값을 null 로 비우거나 모르는 필드를 보내도 422
    assert (
        ctx.client.patch(
            f"{PATH}/{created['id']}", json={"name": None}, headers=XHR
        ).status_code
        == 422
    )
    assert (
        ctx.client.patch(
            f"{PATH}/{created['id']}", json={"data_source_key": "x"}, headers=XHR
        ).status_code
        == 422
    )
    assert ctx.client.get(PATH).json()["items"][0]["series_keys"] == []


@pytest.mark.asyncio
async def test_duplicate_name_is_409_and_missing_is_404(ctx: Ctx):
    _create(ctx, name="경전")
    assert ctx.client.post(PATH, json={"name": "경전"}, headers=XHR).status_code == 409
    other = _create(ctx, name="자서전")
    assert (
        ctx.client.patch(
            f"{PATH}/{other['id']}", json={"name": "경전"}, headers=XHR
        ).status_code
        == 409
    )
    missing = uuid.uuid4()
    assert (
        ctx.client.patch(
            f"{PATH}/{missing}", json={"name": "x"}, headers=XHR
        ).status_code
        == 404
    )
    assert ctx.client.delete(f"{PATH}/{missing}", headers=XHR).status_code == 404


@pytest.mark.asyncio
async def test_save_race_names_only_name_conflict_as_duplicate(ctx: Ctx, monkeypatch):
    """미리 보기(_check_name)를 지난 동시 저장 — 이름 unique 위반만 이름 중복 문구, 그 밖의 충돌은 다시 시도."""
    _create(ctx, name="경전")

    async def skip_check(self, name, own_id) -> None:
        return None

    monkeypatch.setattr(LibraryCategoryAdminService, "_check_name", skip_check)
    res = ctx.client.post(PATH, json={"name": "경전"}, headers=XHR)
    assert (
        res.status_code == 409 and res.json()["detail"] == "같은 이름의 분류가 있어요"
    )

    async def series_race(self, category, series_keys=None) -> None:
        # 다른 관리자가 같은 시리즈를 먼저 다른 분류에 넣었다(PostgreSQL series_key PK 위반 메시지)
        raise IntegrityError(
            "INSERT",
            {},
            Exception(
                'duplicate key value violates unique constraint "hoondok_library_category_series_pkey"'
            ),
        )

    monkeypatch.setattr(LibraryCategoryRepository, "save", series_race)
    body = {"name": "새 분류", "series_keys": ["cheonseong_gyeong"]}
    res = ctx.client.post(PATH, json=body, headers=XHR)
    assert res.status_code == 409
    assert res.json()["detail"] == "다른 변경과 겹쳤어요. 다시 시도해 주세요"


@pytest.mark.asyncio
async def test_assigning_series_moves_it_from_other_category(ctx: Ctx):
    scripture = _create(
        ctx, name="경전", series_keys=["cheonseong_gyeong", "pyeonghwa_gyeong"]
    )
    other = _create(ctx, name="참부모님", series_keys=["chambumo_gyeong"])
    res = ctx.client.patch(
        f"{PATH}/{other['id']}",
        json={"series_keys": ["cheonseong_gyeong", "chambumo_gyeong"]},
        headers=XHR,
    )
    assert res.status_code == 200, res.text
    assert res.json()["series_keys"] == ["cheonseong_gyeong", "chambumo_gyeong"]
    items = {i["id"]: i for i in ctx.client.get(PATH).json()["items"]}
    assert items[scripture["id"]]["series_keys"] == [
        "pyeonghwa_gyeong"
    ]  # 시리즈는 분류 하나에만

    # 같은 분류 안에서 순서만 뒤집어도 그대로 저장된다
    res = ctx.client.patch(
        f"{PATH}/{other['id']}",
        json={"series_keys": ["chambumo_gyeong", "cheonseong_gyeong"]},
        headers=XHR,
    )
    assert res.status_code == 200, res.text
    items = {i["id"]: i for i in ctx.client.get(PATH).json()["items"]}
    assert items[other["id"]]["series_keys"] == ["chambumo_gyeong", "cheonseong_gyeong"]


@pytest.mark.asyncio
async def test_sort_order_patch_reorders_list(ctx: Ctx):
    first = _create(ctx, name="가")
    _create(ctx, name="나")
    res = ctx.client.patch(f"{PATH}/{first['id']}", json={"sort_order": 5}, headers=XHR)
    assert res.status_code == 200 and res.json()["sort_order"] == 5
    assert [i["name"] for i in ctx.client.get(PATH).json()["items"]] == ["나", "가"]
    assert (
        ctx.client.patch(
            f"{PATH}/{first['id']}", json={"sort_order": -1}, headers=XHR
        ).status_code
        == 422
    )
    assert (await _audit_actions(ctx))[-1] == "library_category.update"


@pytest.mark.asyncio
async def test_delete_returns_series_to_unassigned(ctx: Ctx):
    await _add_right(ctx, "천성경.docx", "cheonseong_gyeong")
    created = _create(ctx, name="경전", series_keys=["cheonseong_gyeong"])
    assert ctx.client.delete(f"{PATH}/{created['id']}", headers=XHR).status_code == 204
    assert ctx.client.delete(f"{PATH}/{created['id']}", headers=XHR).status_code == 404
    rows = (await ctx.session.execute(select(LibraryCategorySeries))).scalars().all()
    assert rows == []
    body = ctx.client.get("/hoondok/library").json()
    assert body["categories"] == [] and body["works"][0]["category"] is None
    # 지운 뒤 같은 시리즈를 다른 분류에 다시 넣을 수 있다
    _create(ctx, name="새 경전", series_keys=["cheonseong_gyeong"])
    assert (await _audit_actions(ctx))[-2:] == [
        "library_category.delete",
        "library_category.create",
    ]


# --- 사용자 서고 (API-HD-014 확장) ------------------------------------------------


@pytest.mark.asyncio
async def test_library_without_categories_has_empty_list(ctx: Ctx):
    await _add_right(ctx, "천성경.docx", "cheonseong_gyeong")
    body = ctx.client.get("/hoondok/library").json()
    assert body["categories"] == []
    assert body["works"][0]["category"] is None


@pytest.mark.asyncio
async def test_library_category_matches_assignment_and_hides_hidden(ctx: Ctx):
    await _add_right(ctx, "천성경.docx", "cheonseong_gyeong")
    await _add_right(ctx, "평화경.docx", "pyeonghwa_gyeong")
    await _add_right(ctx, "원리강론.docx", "wonri_gangron")
    await _add_right(ctx, "말씀선집 001권.pdf", "father_anthology")
    scripture = _create(
        ctx, name="경전", series_keys=["pyeonghwa_gyeong", "cheonseong_gyeong"]
    )
    hidden = _create(ctx, name="숨김", series_keys=["wonri_gangron"], is_visible=False)
    anthology = _create(ctx, name="말씀선집", series_keys=["father_anthology"])
    ctx.client.patch(f"{PATH}/{anthology['id']}", json={"sort_order": 0}, headers=XHR)
    ctx.client.patch(f"{PATH}/{scripture['id']}", json={"sort_order": 1}, headers=XHR)

    body = ctx.client.get("/hoondok/library").json()
    assert body["categories"] == [
        {"id": anthology["id"], "name": "말씀선집", "series": ["father_anthology"]},
        {
            "id": scripture["id"],
            "name": "경전",
            "series": ["pyeonghwa_gyeong", "cheonseong_gyeong"],
        },
    ]
    works = {w["series"]: w["category"] for w in body["works"]}
    assert works["cheonseong_gyeong"] == {"id": scripture["id"], "name": "경전"}
    assert works["father_anthology"] == {"id": anthology["id"], "name": "말씀선집"}
    assert works["wonri_gangron"] is None  # 숨긴 분류의 시리즈는 분류 없음("기타")

    ctx.client.patch(f"{PATH}/{hidden['id']}", json={"is_visible": True}, headers=XHR)
    works = {
        w["series"]: w["category"]
        for w in ctx.client.get("/hoondok/library").json()["works"]
    }
    assert works["wonri_gangron"] == {"id": hidden["id"], "name": "숨김"}


# --- 마이그레이션 24bbf2a954e9 ------------------------------------------------------


MIGRATION_TABLES = {"hoondok_library_categories", "hoondok_library_category_series"}


def _migration():
    path = (
        Path(__file__).parents[1]
        / "alembic/versions/24bbf2a954e9_add_hoondok_library_categories.py"
    )
    spec = importlib.util.spec_from_file_location("migration_24bbf2a954e9", path)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _insert_category(conn, name: str) -> uuid.UUID:
    category_id = uuid.uuid4()
    now = datetime(2026, 12, 20, tzinfo=UTC)
    table = LibraryCategory.__table__  # pyright: ignore[reportAttributeAccessIssue]
    conn.execute(
        insert(table).values(
            id=category_id, name=name, sort_order=0, created_at=now, updated_at=now
        )
    )
    return category_id


def _insert_series(conn, key: str, category_id: uuid.UUID) -> None:
    table = LibraryCategorySeries.__table__  # pyright: ignore[reportAttributeAccessIssue]
    conn.execute(
        insert(table).values(series_key=key, category_id=category_id, sort_order=0)
    )


def _up_down_up(conn) -> None:
    """이름 unique·series_key PK·FK ON DELETE CASCADE 가 DB 에서 실제로 걸리는지 본다."""
    module = _migration()
    with Operations.context(MigrationContext.configure(conn)):
        module.upgrade()
        assert MIGRATION_TABLES <= set(inspect(conn).get_table_names())
        scripture = _insert_category(conn, "경전")
        other = _insert_category(conn, "자서전")
        with pytest.raises(IntegrityError), conn.begin_nested():
            _insert_category(conn, "경전")  # 같은 이름은 한 분류
        _insert_series(conn, "cheonseong_gyeong", scripture)
        with pytest.raises(IntegrityError), conn.begin_nested():
            _insert_series(conn, "cheonseong_gyeong", other)  # 시리즈는 분류 하나에만
        conn.execute(
            sql("DELETE FROM hoondok_library_categories WHERE name = :name"),
            {"name": "경전"},
        )
        left = conn.execute(
            sql("SELECT count(*) FROM hoondok_library_category_series")
        ).scalar_one()
        assert left == 0  # 분류를 지우면 배정도 지워진다

        module.downgrade()
        assert not MIGRATION_TABLES & set(inspect(conn).get_table_names())
        module.upgrade()
        assert MIGRATION_TABLES <= set(inspect(conn).get_table_names())


def test_migration_constraints_and_up_down_up_on_sqlite():
    engine = create_engine("sqlite://")

    @event.listens_for(engine, "connect")
    def _foreign_keys_on(dbapi_connection, _record) -> None:
        dbapi_connection.execute(
            "PRAGMA foreign_keys=ON"
        )  # SQLite 는 FK 를 기본으로 끈다

    with engine.begin() as conn:
        _up_down_up(conn)
    engine.dispose()


CATEGORIES_PG_URL = os.environ.get("LIBRARY_CATEGORIES_MIGRATION_TEST_DATABASE_URL")


@pytest.mark.skipif(not CATEGORIES_PG_URL, reason="격리 PostgreSQL 명시 URL 필요")
@pytest.mark.asyncio
async def test_migration_constraints_and_up_down_up_on_postgres():
    """격리 PG 의 임시 스키마에서 업·다운·업을 돌린다(끝나면 스키마째 지운다)."""
    assert CATEGORIES_PG_URL and CATEGORIES_PG_URL.startswith("postgresql+asyncpg://")
    engine = create_async_engine(CATEGORIES_PG_URL)
    schema = f"library_categories_{uuid.uuid4().hex[:12]}"

    def run(connection) -> None:
        connection.execute(sql(f"SET search_path TO {schema}"))
        _up_down_up(connection)

    try:
        async with engine.begin() as conn:
            await conn.execute(sql(f"CREATE SCHEMA {schema}"))
            await conn.run_sync(run)
    finally:
        async with engine.begin() as conn:
            await conn.execute(sql(f"DROP SCHEMA IF EXISTS {schema} CASCADE"))
        await engine.dispose()
