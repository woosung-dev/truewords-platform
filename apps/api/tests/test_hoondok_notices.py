"""훈독 공지 (API-HD-078~082) — 공개 범위·정렬·분류 탭·이전/다음글·admin 분류/글 관리·감사 기록."""

import uuid
from datetime import UTC, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_notice_admin_service, get_notice_service
from app.modules.hoondok.notice_models import Notice, NoticeCategory
from app.modules.hoondok.notices.notices_repository import NoticeRepository
from app.modules.hoondok.notices.notices_service import NoticeAdminService, NoticeService, make_excerpt

XHR = {"X-Requested-With": "XMLHttpRequest"}
BASE = datetime(2026, 12, 1, tzinfo=UTC)


def make_notice(
    n: int,
    *,
    status: str = "published",
    pinned: bool = False,
    category: NoticeCategory | None = None,
    body: str = "본문",
) -> Notice:
    at = BASE + timedelta(days=n)
    return Notice(
        id=uuid.UUID(int=n),
        title=f"공지 {n}",
        body=body,
        status=status,
        pinned=pinned,
        category_id=category.id if category else None,
        published_at=at if status == "published" else None,
        created_at=at,
        updated_at=at,
    )


def test_excerpt_flattens_whitespace_and_cuts():
    assert make_excerpt("첫 줄\n\n  둘째   줄") == "첫 줄 둘째 줄"
    long = "가" * 100
    assert make_excerpt(long) == "가" * 80 + "…"


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[NoticeCategory.__table__, Notice.__table__, AdminAuditLog.__table__],  # pyright: ignore[reportAttributeAccessIssue]
        )
    session = AsyncSession(engine, expire_on_commit=False)
    repo = NoticeRepository(session)
    app.dependency_overrides[get_notice_service] = lambda: NoticeService(repo)
    app.dependency_overrides[get_notice_admin_service] = lambda: NoticeAdminService(repo)
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4(), "email": settings.demo_admin_email}
    client = TestClient(app)
    client.session = session  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        for provider in (get_notice_service, get_notice_admin_service, get_admin_service, get_current_admin):
            app.dependency_overrides.pop(provider, None)
        await session.close()
        await engine.dispose()


async def add(client: TestClient, *rows: SQLModel) -> None:
    session: AsyncSession = client.session  # type: ignore[attr-defined]
    session.add_all(rows)
    await session.commit()


def category(name: str, position: int = 0) -> NoticeCategory:
    return NoticeCategory(name=name, position=position, created_at=BASE)


# --- 공개 -------------------------------------------------------------------


@pytest.mark.asyncio
async def test_public_list_hides_drafts_and_puts_pinned_first(ctx: TestClient):
    await add(ctx, make_notice(1), make_notice(2, pinned=True), make_notice(3), make_notice(4, status="draft"))
    body = ctx.get("/hoondok/notices").json()
    assert [i["title"] for i in body["items"]] == ["공지 2", "공지 3", "공지 1"]
    assert body["total"] == 3
    assert body["items"][0]["pinned"] is True


@pytest.mark.asyncio
async def test_public_categories_only_with_published_and_filter(ctx: TestClient):
    guide, event, empty = category("안내", 1), category("행사", 0), category("점검", 2)
    await add(ctx, guide, event, empty)
    await add(
        ctx,
        make_notice(1, category=guide),
        make_notice(2, category=event),
        make_notice(3, category=empty, status="draft"),  # 초안만 있는 분류는 탭이 없다
        make_notice(4),
    )
    body = ctx.get("/hoondok/notices").json()
    assert [c["name"] for c in body["categories"]] == ["행사", "안내"]  # position 순
    filtered = ctx.get(f"/hoondok/notices?category={guide.id}").json()
    assert [i["title"] for i in filtered["items"]] == ["공지 1"]
    assert filtered["items"][0]["category"] == {"id": str(guide.id), "name": "안내"}
    assert len(filtered["categories"]) == 2  # 필터와 상관없이 같은 탭 목록


@pytest.mark.asyncio
async def test_public_list_paginates(ctx: TestClient):
    await add(ctx, *(make_notice(i) for i in range(1, 6)))
    page = ctx.get("/hoondok/notices?page=2&page_size=2").json()
    assert [i["title"] for i in page["items"]] == ["공지 3", "공지 2"]
    assert page["total"] == 5


@pytest.mark.asyncio
async def test_public_detail_with_neighbors_and_draft_404(ctx: TestClient):
    await add(ctx, make_notice(1), make_notice(2, status="draft"), make_notice(3, pinned=True), make_notice(4))
    mid = ctx.get(f"/hoondok/notices/{uuid.UUID(int=3)}").json()
    assert mid["body"] == "본문"
    assert mid["prev"] == {"id": str(uuid.UUID(int=1)), "title": "공지 1"}  # 초안(2)은 건너뛴다
    assert mid["next"] == {"id": str(uuid.UUID(int=4)), "title": "공지 4"}
    first = ctx.get(f"/hoondok/notices/{uuid.UUID(int=1)}").json()
    assert first["prev"] is None
    assert ctx.get(f"/hoondok/notices/{uuid.UUID(int=2)}").status_code == 404
    assert ctx.get(f"/hoondok/notices/{uuid.UUID(int=99)}").status_code == 404


# --- admin 분류 ---------------------------------------------------------------


@pytest.mark.asyncio
async def test_admin_category_create_rename_duplicate(ctx: TestClient):
    res = ctx.post("/admin/hoondok/notice-categories", json={"name": "  행사 "}, headers=XHR)
    assert res.status_code == 201
    cat = res.json()
    assert cat["name"] == "행사" and cat["position"] == 0 and cat["notice_count"] == 0
    second = ctx.post("/admin/hoondok/notice-categories", json={"name": "안내"}, headers=XHR).json()
    assert second["position"] == 1  # 맨 뒤로 들어간다
    assert ctx.post("/admin/hoondok/notice-categories", json={"name": "행사"}, headers=XHR).status_code == 409
    assert ctx.post("/admin/hoondok/notice-categories", json={"name": "   "}, headers=XHR).status_code == 422
    dup = ctx.patch(f"/admin/hoondok/notice-categories/{second['id']}", json={"name": "행사"}, headers=XHR)
    assert dup.status_code == 409
    renamed = ctx.patch(
        f"/admin/hoondok/notice-categories/{second['id']}", json={"name": "소식", "position": 0}, headers=XHR
    )
    assert renamed.status_code == 200 and renamed.json()["name"] == "소식"
    names = [c["name"] for c in ctx.get("/admin/hoondok/notice-categories").json()["items"]]
    assert names == ["소식", "행사"]  # 같은 순서면 이름순


@pytest.mark.asyncio
async def test_admin_category_delete_keeps_notices_uncategorized(ctx: TestClient):
    cat = category("행사")
    await add(ctx, cat)
    await add(ctx, make_notice(1, category=cat))
    counts = ctx.get("/admin/hoondok/notice-categories").json()["items"][0]
    assert counts["notice_count"] == 1 and counts["published_count"] == 1
    assert ctx.delete(f"/admin/hoondok/notice-categories/{cat.id}", headers=XHR).status_code == 204
    detail = ctx.get(f"/hoondok/notices/{uuid.UUID(int=1)}").json()
    assert detail["category"] is None
    assert ctx.get("/hoondok/notices").json()["categories"] == []
    assert ctx.delete(f"/admin/hoondok/notice-categories/{cat.id}", headers=XHR).status_code == 404


@pytest.mark.asyncio
async def test_admin_writes_require_csrf(ctx: TestClient):
    assert ctx.post("/admin/hoondok/notice-categories", json={"name": "행사"}).status_code == 403
    assert ctx.post("/admin/hoondok/notices", json={"title": "t", "body": "b"}).status_code == 403


# --- admin 글 ---------------------------------------------------------------


@pytest.mark.asyncio
async def test_admin_notice_lifecycle_and_published_at_kept(ctx: TestClient):
    cat = ctx.post("/admin/hoondok/notice-categories", json={"name": "안내"}, headers=XHR).json()
    res = ctx.post(
        "/admin/hoondok/notices",
        json={"title": " 점검 안내 ", "body": "새벽 2시~4시\n\n잠시 쉬어요", "category_id": cat["id"]},
        headers=XHR,
    )
    assert res.status_code == 201
    created = res.json()
    assert created["title"] == "점검 안내" and created["status"] == "draft" and created["published_at"] is None
    assert ctx.get("/hoondok/notices").json()["total"] == 0  # 초안은 안 보인다

    published = ctx.patch(f"/admin/hoondok/notices/{created['id']}", json={"status": "published"}, headers=XHR).json()
    first_at = published["published_at"]
    assert first_at is not None
    assert ctx.get(f"/hoondok/notices/{created['id']}").json()["category"]["name"] == "안내"

    ctx.patch(f"/admin/hoondok/notices/{created['id']}", json={"status": "draft"}, headers=XHR)
    again = ctx.patch(
        f"/admin/hoondok/notices/{created['id']}", json={"status": "published", "pinned": True}, headers=XHR
    ).json()
    assert again["published_at"] == first_at  # 다시 게시해도 처음 게시 시각을 유지한다
    assert again["pinned"] is True

    cleared = ctx.patch(f"/admin/hoondok/notices/{created['id']}", json={"category_id": None}, headers=XHR).json()
    assert cleared["category"] is None

    listed = ctx.get("/admin/hoondok/notices?status=published").json()
    assert listed["total"] == 1
    assert ctx.delete(f"/admin/hoondok/notices/{created['id']}", headers=XHR).status_code == 204
    assert ctx.get(f"/admin/hoondok/notices/{created['id']}").status_code == 404


@pytest.mark.asyncio
async def test_admin_notice_validation(ctx: TestClient):
    missing = ctx.post(
        "/admin/hoondok/notices", json={"title": "t", "body": "b", "category_id": str(uuid.uuid4())}, headers=XHR
    )
    assert missing.status_code == 422
    assert ctx.post("/admin/hoondok/notices", json={"title": " ", "body": "b"}, headers=XHR).status_code == 422
    created = ctx.post("/admin/hoondok/notices", json={"title": "t", "body": "b"}, headers=XHR).json()
    assert ctx.patch(f"/admin/hoondok/notices/{created['id']}", json={"title": None}, headers=XHR).status_code == 422
    assert ctx.patch(f"/admin/hoondok/notices/{created['id']}", json={"views": 1}, headers=XHR).status_code == 422
    assert ctx.patch(f"/admin/hoondok/notices/{uuid.uuid4()}", json={"pinned": True}, headers=XHR).status_code == 404


@pytest.mark.asyncio
async def test_admin_changes_are_audited(ctx: TestClient):
    cat = ctx.post("/admin/hoondok/notice-categories", json={"name": "행사"}, headers=XHR).json()
    notice = ctx.post("/admin/hoondok/notices", json={"title": "t", "body": "긴 본문"}, headers=XHR).json()
    ctx.patch(f"/admin/hoondok/notices/{notice['id']}", json={"body": "바뀐 본문"}, headers=XHR)
    ctx.delete(f"/admin/hoondok/notice-categories/{cat['id']}", headers=XHR)
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    logs = (await session.execute(select(AdminAuditLog).order_by(col(AdminAuditLog.created_at)))).scalars().all()
    assert [log.action for log in logs] == [
        "notice_category.create",
        "notice.create",
        "notice.update",
        "notice_category.delete",
    ]
    assert logs[2].changes == {"body": "changed"}  # 본문 원문은 감사 기록에 싣지 않는다
