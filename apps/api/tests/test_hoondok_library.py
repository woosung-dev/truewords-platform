"""말씀 서고 3계층·읽기 기록 회귀 (PLAN-HD-007 트랙 A, API-HD-014/016 확장 · 023~028 · 053)."""

import uuid

import pytest
from fastapi.testclient import TestClient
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
from app.modules.hoondok.models import (
    ContentRight,
    PassageHighlight,
    PassageMark,
    ReadingPosition,
    SeriesCover,
    VolumeSection,
)
from app.modules.hoondok.practice.repository import JeongseongRepository
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.library_series import (
    label_sort_key,
    series_title,
    volume_label,
    volume_sort_key,
)
from app.modules.hoondok.reading.library_service import LibraryService, majority_grade
from app.modules.identity.dependencies import COOKIE_NAME, get_identity_repository
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.service import IdentityService
from app.modules.qdrant import QdrantPoint

XHR = {"X-Requested-With": "XMLHttpRequest"}
ADMIN_ID = uuid.uuid4()
BODY = "감사하는 마음으로 하루를 시작하고 서로를 존중하며 작은 일에서도 사랑을 실천하는 삶을 살아가야 합니다."
# 구절 형광펜(API-HD-053) 기본 입력 — 7번 단락 5번째 글자부터 8번 단락 12번째 글자 앞까지
HIGHLIGHT = {
    "volume": "천성경.docx",
    "chunk_id": "c-7",
    "start_chunk_index": 7,
    "start_offset": 5,
    "end_chunk_index": 8,
    "end_offset": 12,
    "quote": "하루를 시작하고 서로를 존중하며",
    "color": 1,
}


@pytest.fixture
async def ctx():
    """aiosqlite 로 실 라우터·실 리포를 그대로 쓴다 (test_hoondok_journey.py 선례)."""
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                User.__table__,
                UserIdentity.__table__,
                ContentRight.__table__,
                VolumeSection.__table__,
                ReadingPosition.__table__,
                PassageMark.__table__,
                PassageHighlight.__table__,
                SeriesCover.__table__,  # pyright: ignore[reportAttributeAccessIssue]
                AdminAuditLog.__table__,
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    library = LibraryRepository(session)
    qdrant = _FakeQdrant()
    journey = JourneyService(
        JourneyRepository(session),
        qdrant,
        JeongseongRepository(session),
        library=library,
    )
    users = UserRepository(session)
    app.dependency_overrides[get_library_service] = lambda: LibraryService(library, qdrant)
    app.dependency_overrides[get_journey_service] = lambda: journey
    app.dependency_overrides[get_identity_repository] = lambda: users
    app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
    # require_admin_gate 가 데모 게이트 이메일을 확인한다 (main.py `_ADMIN_GATE`).
    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": ADMIN_ID,
        "email": settings.demo_admin_email,
    }
    client = TestClient(app)
    client.session = session  # type: ignore[attr-defined]
    client.qdrant = qdrant  # type: ignore[attr-defined]
    client.users = users  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        for provider in (
            get_library_service,
            get_journey_service,
            get_identity_repository,
            get_admin_service,
            get_current_admin,
        ):
            app.dependency_overrides.pop(provider, None)
        await session.close()
        await engine.dispose()


class _FakeQdrant:
    """원문 조회에 필요한 최소 동작만. 청크 200개짜리 권 하나를 흉내낸다."""

    total = 200

    async def count(self, *_args, **_kwargs) -> int:
        return self.total

    async def scroll(self, _collection, scroll_filter=None, limit=20, **_kwargs):
        # 원문 조회는 chunk_index 범위로 읽는다 — 범위가 있으면 그 시작부터 돌려준다
        ranges = [c["range"] for c in (scroll_filter or {}).get("must", []) if "range" in c]
        start = ranges[0]["gte"] if ranges else self.page_start
        points = [
            QdrantPoint(
                start + i,
                0,
                {"volume": "천성경.docx", "chunk_index": start + i, "text": f"{start + i} {BODY}"},
            )
            for i in range(limit)
        ]
        return points, None

    async def retrieve(self, _collection, ids):
        return []

    page_start = 0


async def add_right(session: AsyncSession, volume: str, **kwargs) -> ContentRight:
    defaults: dict = {
        "volume": volume,
        "work_title": kwargs.pop("work_title", volume),
        "status": "allowed",
        "scope_search": True,
        "scope_full_text": True,
    }
    defaults.update(kwargs)
    right = ContentRight(**defaults)
    session.add(right)
    await session.commit()
    return right


async def login(client: TestClient, email: str = "reader@example.com") -> User:
    # 가입 API 는 닫혔다 — 저장소에 직접 만들고 issue_token 쿠키를 건다.
    user = await client.users.create(User(email=email, display_name="식구"))  # type: ignore[attr-defined]
    client.cookies.set(COOKIE_NAME, IdentityService.issue_token(user))
    return user


def _race_first_save(monkeypatch, rival) -> None:
    """첫 저장 직전에 같은 unique 키의 행(rival)을 먼저 커밋해 실제 unique 위반을 낸다."""
    save = LibraryRepository._save
    raced = False

    async def racing(self, row):
        nonlocal raced
        if not raced:
            raced = True
            self.session.add(rival(row))
            await self.session.commit()
        return await save(self, row)

    monkeypatch.setattr(LibraryRepository, "_save", racing)


# --- 단위: 시리즈 상수 -------------------------------------------------------


def test_volume_label_and_sort_key():
    # 표시 라벨은 0 채움 없는 숫자다 — 파일명의 "001권" 을 그대로 보이지 않는다 (디자인 점검 서고 "001권" 재현)
    assert volume_label("말씀선집   001권.pdf", "father_anthology") == "1권"
    assert volume_label("말씀선집 56권", "father_anthology") == "56권"
    assert volume_label("말씀선집 355권.pdf", "father_anthology") == "355권"
    assert volume_label("천성경 (증보판).docx", "cheonseong_gyeong", "천성경") == "천성경"
    assert sorted(["10권", "100권", "1권"], key=label_sort_key) == ["1권", "10권", "100권"]
    assert series_title("cheonseong_gyeong") == "천성경"
    assert series_title("what_is_this") == "what_is_this"  # 미등록 키는 키 그대로


# 운영 Qdrant volume 키(파일명) 그대로 — 번호 뒤 '-' 또는 공백, 끝에 " 인쇄용.pdf"
COMMEMORATIVE = {
    "06-미래의 희망 퓨어워터 인쇄용.pdf": "미래의 희망 퓨어워터",
    "07 신종족메시아와 천보원 비전 인쇄용.pdf": "신종족메시아와 천보원 비전",
    "08 참부모님 기도 인쇄용.pdf": "참부모님 기도",
    "09 참부모님 건강생활 인쇄용.pdf": "참부모님 건강생활",
    "10 천일국 뜻길 인쇄용.pdf": "천일국 뜻길",
    "11 창조이상세계와 지구의 미래 인쇄용.pdf": "창조이상세계와 지구의 미래",
    "17 참부모님 100선 휘호 인쇄용.pdf": "참부모님 100선 휘호",
}


def test_commemorative_label_strips_number_and_print_suffix():
    assert series_title("commemorative_2020") == "2020 기념문집"
    for volume, title in COMMEMORATIVE.items():
        assert volume_label(volume, "commemorative_2020", "2020 기념문집") == title
    # 이름 규칙에서 벗어난 파일은 원장 work_title 로 폴백한다
    assert volume_label("기념문집 해설.pdf", "commemorative_2020", "2020 기념문집") == "2020 기념문집"


def test_commemorative_sorts_by_file_number_not_title():
    volumes = list(COMMEMORATIVE)[::-1]
    ordered = sorted(
        volumes,
        key=lambda v: volume_sort_key(v, "commemorative_2020", volume_label(v, "commemorative_2020")),
    )
    assert [v[:2] for v in ordered] == ["06", "07", "08", "09", "10", "11", "17"]
    # 다른 시리즈는 기존 라벨 정렬 그대로
    assert volume_sort_key("말씀선집 010권.pdf", "father_anthology", "10권") == label_sort_key("10권")


def test_majority_grade_ties_fall_back_to_r():
    assert majority_grade(["O1", "O1", "O2"]) == "O1"
    assert majority_grade(["O1", "O2"]) == "R"  # 동률
    assert majority_grade([]) == "R"


# --- API-HD-014 확장: works 집계 --------------------------------------------


@pytest.mark.asyncio
async def test_library_works_aggregates_by_series(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", authority_grade="O1")
    await add_right(session, "평화경.docx", book_series="pyeonghwa_gyeong", authority_grade="O1")
    await add_right(session, "말씀선집 001권.pdf", book_series="father_anthology", authority_grade="O1")
    await add_right(session, "말씀선집 002권.pdf", book_series="father_anthology", authority_grade="O2")
    await add_right(session, "말씀선집 003권.pdf", book_series="father_anthology", authority_grade="O1")
    # 등록만 되고 아직 열리지 않은 권 — volume_count 에는 들어가고 allowed_count 에는 빠진다
    await add_right(session, "말씀선집 004권.pdf", book_series="father_anthology", status="pending")
    # book_series 없는 행은 works 에서 제외(items 에는 남는다)
    await add_right(session, "기타 자료.docx")

    body = ctx.get("/hoondok/library").json()
    works = {w["series"]: w for w in body["works"]}
    assert set(works) == {"cheonseong_gyeong", "pyeonghwa_gyeong", "father_anthology"}
    assert len(body["items"]) == 6  # 허용 6권(pending 제외), 시리즈 없는 행 포함

    anthology = works["father_anthology"]
    assert anthology["title"] == "문선명선생 말씀선집"
    assert anthology["volume_count"] == 4  # pending 포함 등록 전체
    assert anthology["allowed_count"] == 3
    assert anthology["authority_grade"] == "O1"  # 최빈(O1 2건 > O2 1건)
    assert anthology["scope_search"] is True and anthology["scope_full_text"] is True
    assert [w["title"] for w in body["works"]] == sorted(w["title"] for w in body["works"])


@pytest.mark.asyncio
async def test_library_works_excludes_series_without_allowed_rows(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "통일사상요강.docx", book_series="tongil_thought", status="pending")
    body = ctx.get("/hoondok/library").json()
    assert body["works"] == [] and body["items"] == []


# --- API-HD-023 시리즈 상세 --------------------------------------------------


@pytest.mark.asyncio
async def test_series_detail_sorts_labels_and_counts_sections(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    for number, chunks in (("010", 300), ("001", 100), ("100", None)):
        await add_right(
            session,
            f"말씀선집   {number}권.pdf",
            book_series="father_anthology",
            authority_grade="O1",
            chunk_count=chunks,
        )
    session.add(
        VolumeSection(
            volume="말씀선집   001권.pdf",
            position=1,
            level=2,
            title="승리하는 하나님의 정병",
            start_chunk_index=0,
            end_chunk_index=19,
        )
    )
    await session.commit()

    body = ctx.get("/hoondok/library/father_anthology").json()
    assert body["title"] == "문선명선생 말씀선집" and body["authority_grade"] == "O1"
    assert [v["label"] for v in body["volumes"]] == ["1권", "10권", "100권"]
    assert [v["total_chunks"] for v in body["volumes"]] == [100, 300, None]
    assert [v["section_count"] for v in body["volumes"]] == [1, 0, 0]


@pytest.mark.asyncio
async def test_series_detail_commemorative_one_card_with_volumes_in_file_order(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    for volume in (
        "17 참부모님 100선 휘호 인쇄용.pdf",
        "06-미래의 희망 퓨어워터 인쇄용.pdf",
        "10 천일국 뜻길 인쇄용.pdf",
    ):
        await add_right(
            session, volume, book_series="commemorative_2020", work_title="2020 기념문집", authority_grade="O2"
        )

    works = ctx.get("/hoondok/library").json()["works"]
    assert [(w["series"], w["title"], w["allowed_count"]) for w in works] == [
        ("commemorative_2020", "2020 기념문집", 3)
    ]
    body = ctx.get("/hoondok/library/commemorative_2020").json()
    assert body["title"] == "2020 기념문집" and body["authority_grade"] == "O2"
    assert [v["label"] for v in body["volumes"]] == ["미래의 희망 퓨어워터", "천일국 뜻길", "참부모님 100선 휘호"]


@pytest.mark.asyncio
async def test_series_detail_404_when_unknown_or_no_allowed_rows(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    assert ctx.get("/hoondok/library/nope").status_code == 404
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", status="withdrawn")
    assert ctx.get("/hoondok/library/cheonseong_gyeong").status_code == 404


# --- API-HD-024 장 목차 ------------------------------------------------------


@pytest.mark.asyncio
async def test_sections_rights_gate_and_empty_list(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    # 검색만 열린 권은 목차도 볼 수 없다 (API-HD-016 과 같은 게이트)
    await add_right(session, "검색만.docx", scope_full_text=False)
    assert ctx.get("/hoondok/sections/검색만.docx").status_code == 404
    assert ctx.get("/hoondok/sections/없는권.docx").status_code == 404

    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong")
    assert ctx.get("/hoondok/sections/천성경.docx").json() == {
        "volume": "천성경.docx",
        "sections": [],
    }

    session.add(
        VolumeSection(
            volume="천성경.docx",
            position=1,
            level=1,
            title="제1편 하나님",
            start_chunk_index=0,
            end_chunk_index=99,
            spoken_on="1956-04-08",
            place="전 본부교회",
        )
    )
    await session.commit()
    sections = ctx.get("/hoondok/sections/천성경.docx").json()["sections"]
    assert sections == [
        {
            "position": 1,
            "level": 1,
            "title": "제1편 하나님",
            "start_chunk_index": 0,
            "end_chunk_index": 99,
            "spoken_on": "1956-04-08",
            "place": "전 본부교회",
        }
    ]


def test_sections_route_is_not_swallowed_by_words_path():
    """`/hoondok/words/{volume:path}` 는 greedy 라 목차를 별도 경로에 둔다 — 회귀 방지."""
    import sys

    sys.path.insert(0, "tests")
    from route_helpers import iter_api_routes

    paths = {getattr(r, "path", "") for r, _ in iter_api_routes(app)}
    assert "/hoondok/sections/{volume:path}" in paths
    assert "/hoondok/words/{volume:path}/sections" not in paths


# --- API-HD-016 확장: section 파라미터 --------------------------------------


@pytest.mark.asyncio
async def test_words_section_maps_to_page_and_returns_current_section(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong")
    session.add_all(
        [
            VolumeSection(
                volume="천성경.docx",
                position=1,
                level=1,
                title="제1편 하나님",
                start_chunk_index=0,
                end_chunk_index=44,
            ),
            VolumeSection(
                volume="천성경.docx",
                position=2,
                level=2,
                title="제2장 하나님의 속성",
                start_chunk_index=45,
                end_chunk_index=99,
            ),
        ]
    )
    await session.commit()

    body = ctx.get("/hoondok/words/천성경.docx?section=2").json()
    # 구간은 목차 칸 경계에서 나뉜다: 0~44(45청크 → 15구간), 45~99(55청크 → 19구간), 100~199(목차 밖 → 34구간)
    assert body["page"] == 16
    assert [c["chunk_index"] for c in body["chunks"]] == [45, 46, 47]
    assert body["page_size"] == 3 and body["total_chunks"] == 200 and body["total_pages"] == 68
    assert (body["section_part"], body["section_parts"], body["next_page_size"]) == (1, 19, 3)
    assert body["work_title"] == "천성경.docx"
    assert body["section"] == {"position": 2, "level": 2, "title": "제2장 하나님의 속성"}

    # page 로만 들어오면 첫 청크를 품는 장이다
    plain = ctx.get("/hoondok/words/천성경.docx?page=3").json()
    assert [c["chunk_index"] for c in plain["chunks"]][0] == 6
    assert plain["section"] == {"position": 1, "level": 1, "title": "제1편 하나님"}

    # 청크 번호(이어 읽기)로 들어오면 그 청크를 품는 구간이다
    at = ctx.get("/hoondok/words/천성경.docx?at=47").json()
    assert at["page"] == 16 and at["section"]["position"] == 2

    assert ctx.get("/hoondok/words/천성경.docx?section=99").status_code == 404


@pytest.mark.asyncio
async def test_words_without_sections_returns_null_section(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    ctx.qdrant.page_start = 0  # type: ignore[attr-defined]
    assert ctx.get("/hoondok/words/천성경.docx").json()["section"] is None


# --- API-HD-025 이어 읽기 ----------------------------------------------------


@pytest.mark.asyncio
async def test_reading_position_upsert_and_newest_first(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", work_title="천성경")
    await add_right(session, "말씀선집   001권.pdf", book_series="father_anthology", work_title="말씀선집 1권")
    await login(ctx)

    first = ctx.put("/hoondok/me/reading-position/천성경.docx", json={"chunk_index": 12}, headers=XHR)
    assert first.status_code == 200
    assert first.json()["chunk_index"] == 12 and first.json()["label"] == "천성경"
    assert first.json()["series"] == "cheonseong_gyeong"

    ctx.put("/hoondok/me/reading-position/천성경.docx", json={"chunk_index": 34}, headers=XHR)
    ctx.put(
        "/hoondok/me/reading-position/말씀선집   001권.pdf",
        json={"chunk_index": 5},
        headers=XHR,
    )
    rows = (await session.execute(select(ReadingPosition))).scalars().all()
    assert len(rows) == 2  # upsert — 천성경은 1행 유지

    items = ctx.get("/hoondok/me/reading-positions").json()["items"]
    assert [i["volume"] for i in items] == ["말씀선집   001권.pdf", "천성경.docx"]  # 최신순
    assert items[0]["label"] == "1권"
    assert items[1]["chunk_index"] == 34
    # volume 필터
    filtered = ctx.get("/hoondok/me/reading-positions?volume=천성경.docx").json()["items"]
    assert len(filtered) == 1 and filtered[0]["volume"] == "천성경.docx"


@pytest.mark.asyncio
async def test_concurrent_first_position_keeps_one_row(ctx: TestClient, monkeypatch):
    """새 책에서 첫 저장 두 개가 겹쳐 unique 에 걸려도(롤백) 200 이고, 나중에 보낸 위치가 남는다."""
    await add_right(ctx.session, "천성경.docx", book_series="cheonseong_gyeong", work_title="천성경")
    await login(ctx)
    _race_first_save(monkeypatch, lambda row: ReadingPosition(user_id=row.user_id, volume=row.volume, chunk_index=3))

    res = ctx.put("/hoondok/me/reading-position/천성경.docx", json={"chunk_index": 12}, headers=XHR)
    assert res.status_code == 200
    body = res.json()
    assert (body["chunk_index"], body["work_title"], body["series"], body["label"]) == (
        12,
        "천성경",
        "cheonseong_gyeong",
        "천성경",
    )
    assert [i["chunk_index"] for i in ctx.get("/hoondok/me/reading-positions").json()["items"]] == [12]


@pytest.mark.asyncio
async def test_reading_position_404_on_disallowed_volume(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "검색만.docx", scope_full_text=False)
    await login(ctx)
    assert ctx.put("/hoondok/me/reading-position/검색만.docx", json={"chunk_index": 1}, headers=XHR).status_code == 404
    assert ctx.put("/hoondok/me/reading-position/없음.docx", json={"chunk_index": 1}, headers=XHR).status_code == 404


# --- API-HD-026 단락 표시 ----------------------------------------------------


@pytest.mark.asyncio
async def test_me_routes_require_login_and_csrf(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    assert ctx.get("/hoondok/me/reading-positions").status_code == 401

    highlight_url = f"/hoondok/me/highlights/{uuid.uuid4()}"
    assert ctx.get("/hoondok/me/highlights").status_code == 401
    assert ctx.post("/hoondok/me/highlights", json=HIGHLIGHT, headers=XHR).status_code == 401
    assert ctx.patch(highlight_url, json={"color": 2}, headers=XHR).status_code == 401
    assert ctx.delete(highlight_url, headers=XHR).status_code == 401

    await login(ctx)
    assert ctx.put("/hoondok/me/reading-position/천성경.docx", json={"chunk_index": 1}).status_code == 403
    assert ctx.post("/hoondok/me/highlights", json=HIGHLIGHT).status_code == 403
    assert ctx.patch(highlight_url, json={"color": 2}).status_code == 403
    assert ctx.delete(highlight_url).status_code == 403
    # CSRF 로 막힌 POST 는 아무것도 남기지 않는다
    assert (await session.execute(select(PassageHighlight))).scalars().all() == []


def test_csrf_dependency_is_declared_on_every_mutating_route():
    """경로 의존성 누락을 라우트 정의 수준에서 잠근다 (test_hoondok_notifications.py 선례)."""
    import sys

    sys.path.insert(0, "tests")
    from route_helpers import dependency_callables, iter_api_routes

    from app.modules.identity.dependencies import verify_csrf

    mutating = {
        ("PUT", "/hoondok/me/reading-position/{volume:path}"),
        ("POST", "/hoondok/me/highlights"),
        ("PATCH", "/hoondok/me/highlights/{highlight_id}"),
        ("DELETE", "/hoondok/me/highlights/{highlight_id}"),
        ("POST", "/hoondok/me/bookmarks"),
        ("DELETE", "/hoondok/me/bookmarks/{bookmark_id}"),
    }
    found = set()
    for route, inherited in iter_api_routes(app):
        for method in getattr(route, "methods", None) or set():
            key = (method, getattr(route, "path", None))
            if key in mutating:
                assert verify_csrf in dependency_callables(route, inherited), f"{key} 에 verify_csrf 누락"
                found.add(key)
    assert found == mutating


# --- API-HD-155 북마크 -------------------------------------------------------

BOOKMARK = {"volume": "천성경.docx", "chunk_id": "c-6", "chunk_index": 6, "excerpt": "감사하는 마음으로"}


@pytest.mark.asyncio
async def test_bookmark_add_twice_list_and_delete(ctx: TestClient):
    session = ctx.session
    await add_right(session, "천성경.docx")
    for position, level, title, end in ((1, 1, "제1편", 19), (2, 2, "1장 참사랑", 9)):
        session.add(
            VolumeSection(
                volume="천성경.docx",
                position=position,
                level=level,
                title=title,
                start_chunk_index=0,
                end_chunk_index=end,
            )
        )
    user = await login(ctx)
    # 예전 형광펜 행은 북마크 목록에 섞이지 않는다
    session.add(PassageMark(user_id=user.id, chunk_id="c-9", volume="천성경.docx", chunk_index=9, kind="highlight"))
    await session.commit()

    first = ctx.post("/hoondok/me/bookmarks", json=BOOKMARK, headers=XHR)
    assert first.status_code == 201
    assert first.json()["section_title"] == "1장 참사랑"  # 가장 좁은 칸
    again = ctx.post("/hoondok/me/bookmarks", json=BOOKMARK, headers=XHR)
    assert again.json()["id"] == first.json()["id"]
    later = {**BOOKMARK, "chunk_id": "c-12", "chunk_index": 12}
    second = ctx.post("/hoondok/me/bookmarks", json=later, headers=XHR).json()

    items = ctx.get("/hoondok/me/bookmarks").json()["items"]
    assert [i["id"] for i in items] == [second["id"], first.json()["id"]]  # 최신순
    assert [i["section_title"] for i in items] == ["제1편", "1장 참사랑"]
    assert items[1]["excerpt"] == "감사하는 마음으로" and items[1]["readable"] is True
    assert ctx.get("/hoondok/me/bookmarks?volume=평화경.docx").json()["items"] == []

    url = f"/hoondok/me/bookmarks/{second['id']}"
    assert ctx.delete(url).status_code == 403
    assert ctx.delete(url, headers=XHR).status_code == 204
    assert ctx.delete(url, headers=XHR).status_code == 204  # 멱등
    assert len(ctx.get("/hoondok/me/bookmarks").json()["items"]) == 1


@pytest.mark.asyncio
async def test_concurrent_first_bookmark_returns_saved_row(ctx: TestClient, monkeypatch):
    """두 번 누름이 겹쳐 unique 에 걸려도(롤백) 201 이고 먼저 저장된 행을 돌려준다."""
    await add_right(ctx.session, "천성경.docx", book_series="cheonseong_gyeong", work_title="천성경")
    await login(ctx)
    _race_first_save(
        monkeypatch,
        lambda row: PassageMark(
            user_id=row.user_id, volume=row.volume, chunk_id=row.chunk_id, chunk_index=row.chunk_index, kind=row.kind
        ),
    )

    res = ctx.post("/hoondok/me/bookmarks", json=BOOKMARK, headers=XHR)
    assert res.status_code == 201
    assert (res.json()["work_title"], res.json()["label"]) == ("천성경", "천성경")
    assert [i["id"] for i in ctx.get("/hoondok/me/bookmarks").json()["items"]] == [res.json()["id"]]


@pytest.mark.asyncio
async def test_bookmark_is_private_and_follows_full_text_right(ctx: TestClient):
    session = ctx.session
    right = await add_right(session, "천성경.docx")
    assert ctx.get("/hoondok/me/bookmarks").status_code == 401
    assert ctx.post("/hoondok/me/bookmarks", json=BOOKMARK, headers=XHR).status_code == 401
    owner = await login(ctx, "owner@example.com")
    bookmark_id = ctx.post("/hoondok/me/bookmarks", json=BOOKMARK, headers=XHR).json()["id"]

    await login(ctx, "other@example.com")
    assert ctx.get("/hoondok/me/bookmarks").json()["items"] == []
    ctx.delete(f"/hoondok/me/bookmarks/{bookmark_id}", headers=XHR)
    assert await session.get(PassageMark, uuid.UUID(bookmark_id)) is not None

    ctx.cookies.set(COOKIE_NAME, IdentityService.issue_token(owner))
    right.scope_full_text = False
    session.add(right)
    await session.commit()
    [item] = ctx.get("/hoondok/me/bookmarks").json()["items"]
    assert item["readable"] is False and item["excerpt"] is None and item["section_title"] is None
    denied = ctx.post("/hoondok/me/bookmarks", json={**BOOKMARK, "chunk_id": "c-1"}, headers=XHR)
    assert denied.status_code == 404


# --- API-HD-053 구절 형광펜 --------------------------------------------------


@pytest.mark.asyncio
async def test_highlight_create_list_patch_and_delete(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", work_title="천성경")
    await login(ctx)

    created = ctx.post("/hoondok/me/highlights", json={**HIGHLIGHT, "note": "  새길 말씀  "}, headers=XHR)
    assert created.status_code == 201
    body = created.json()
    highlight_id = body["id"]
    assert uuid.UUID(highlight_id)
    assert (body["start_chunk_index"], body["start_offset"]) == (7, 5)
    assert (body["end_chunk_index"], body["end_offset"]) == (8, 12)
    assert body["chunk_id"] == "c-7" and body["quote"] == HIGHLIGHT["quote"]
    assert body["color"] == 1 and body["note"] == "새길 말씀"  # 앞뒤 공백은 걷는다
    assert body["work_title"] == "천성경" and body["label"] == "천성경"

    # 같은 단락에 두 번째 형광펜 — unique 가 없어 별개 행이다
    second = ctx.post(
        "/hoondok/me/highlights",
        json={**HIGHLIGHT, "start_offset": 0, "end_chunk_index": 7, "end_offset": 3, "note": "   "},
        headers=XHR,
    )
    assert second.status_code == 201
    assert second.json()["note"] is None  # 공백뿐인 메모는 메모가 없는 것
    items = ctx.get("/hoondok/me/highlights").json()["items"]
    assert [i["id"] for i in items] == [second.json()["id"], highlight_id]  # 최신순
    assert len(ctx.get("/hoondok/me/highlights?volume=천성경.docx").json()["items"]) == 2
    assert ctx.get("/hoondok/me/highlights?volume=평화경.docx").json()["items"] == []
    assert len(ctx.get("/hoondok/me/highlights?limit=1").json()["items"]) == 1
    assert ctx.get("/hoondok/me/highlights?limit=501").status_code == 422

    url = f"/hoondok/me/highlights/{highlight_id}"
    recolored = ctx.patch(url, json={"color": 3}, headers=XHR)
    assert recolored.status_code == 200
    assert recolored.json()["color"] == 3 and recolored.json()["note"] == "새길 말씀"  # 보낸 필드만
    assert recolored.json()["updated_at"] >= body["updated_at"]
    # PATCH 는 최신순 맨 앞으로 올린다
    assert ctx.get("/hoondok/me/highlights").json()["items"][0]["id"] == highlight_id

    noted = ctx.patch(url, json={"note": "다시 읽기"}, headers=XHR)
    assert noted.json()["note"] == "다시 읽기" and noted.json()["color"] == 3
    assert ctx.patch(url, json={"note": None}, headers=XHR).json()["note"] is None
    ctx.patch(url, json={"note": "또 메모"}, headers=XHR)
    assert ctx.patch(url, json={"note": ""}, headers=XHR).json()["note"] is None
    # 색을 null 로 보내면 422 — 형광펜은 색 없이 둘 수 없다
    assert ctx.patch(url, json={"color": None}, headers=XHR).status_code == 422
    assert ctx.patch(url, json={"color": 4}, headers=XHR).status_code == 422
    # 범위·인용은 PATCH 로 바뀌지 않는다
    row = await session.get(PassageHighlight, uuid.UUID(highlight_id))
    assert row is not None and (row.start_offset, row.end_offset, row.color) == (5, 12, 3)

    assert ctx.delete(url, headers=XHR).status_code == 204
    assert ctx.delete(url, headers=XHR).status_code == 204  # 멱등
    assert ctx.patch(url, json={"color": 2}, headers=XHR).status_code == 404
    assert [i["id"] for i in ctx.get("/hoondok/me/highlights").json()["items"]] == [second.json()["id"]]


@pytest.mark.asyncio
async def test_other_user_cannot_see_patch_or_delete_my_highlights(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    await login(ctx, "owner@example.com")
    highlight_id = ctx.post("/hoondok/me/highlights", json=HIGHLIGHT, headers=XHR).json()["id"]

    await login(ctx, "other@example.com")  # 쿠키 교체
    url = f"/hoondok/me/highlights/{highlight_id}"
    assert ctx.get("/hoondok/me/highlights").json()["items"] == []
    assert ctx.patch(url, json={"color": 3, "note": "남의 메모"}, headers=XHR).status_code == 404
    assert ctx.delete(url, headers=XHR).status_code == 204  # 멱등이지만 지우지 않는다
    row = await session.get(PassageHighlight, uuid.UUID(highlight_id))
    assert row is not None and row.color == 1 and row.note is None  # 주인의 형광펜은 그대로다


@pytest.mark.asyncio
@pytest.mark.parametrize(
    "override",
    [
        {"end_chunk_index": 7, "end_offset": 5},  # 끝 = 시작
        {"end_chunk_index": 7, "end_offset": 2},  # 같은 단락에서 끝이 앞
        {"start_chunk_index": 8, "end_chunk_index": 7},  # 단락이 거꾸로
        {"start_chunk_index": 3, "end_chunk_index": 8},  # 한 구간 길이(5청크)를 넘는다
        {"color": 0},
        {"color": 4},
        {"quote": ""},
        {"start_offset": -1},
        {"chunk_id": ""},
    ],
)
async def test_highlight_range_and_field_validation(ctx: TestClient, override: dict):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    await login(ctx)
    response = ctx.post("/hoondok/me/highlights", json={**HIGHLIGHT, **override}, headers=XHR)
    assert response.status_code == 422
    assert (await session.execute(select(PassageHighlight))).scalars().all() == []


@pytest.mark.asyncio
async def test_highlight_across_chunks_within_one_page_is_allowed(ctx: TestClient):
    """한 화면 길이(구간 3청크 + 칸 끝에 붙는 다음 청크 1) 안이면 여러 단락에 걸쳐도 된다. 구간 경계는 목차에 따라 달라 길이만 본다."""
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    await login(ctx)
    for start, end in [(0, 3), (21, 24)]:
        response = ctx.post(
            "/hoondok/me/highlights",
            json={**HIGHLIGHT, "start_chunk_index": start, "end_chunk_index": end},
            headers=XHR,
        )
        assert response.status_code == 201


@pytest.mark.asyncio
async def test_highlight_404_when_full_text_not_allowed(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "검색만.docx", scope_full_text=False)
    await add_right(session, "보류.docx", status="pending")
    await login(ctx)
    for volume in ("검색만.docx", "보류.docx", "없음.docx"):
        response = ctx.post("/hoondok/me/highlights", json={**HIGHLIGHT, "volume": volume}, headers=XHR)
        assert response.status_code == 404
    assert (await session.execute(select(PassageHighlight))).scalars().all() == []


@pytest.mark.asyncio
async def test_highlight_readable_follows_full_text_right(ctx: TestClient):
    """`readable` 은 원문(full_text)이 열린 권인지다 — 나의 기록이 quote·원문 링크를 가릴지 정한다.

    권리가 닫혀도 목록에서 빼지 않고(원문 뷰 동작 그대로) `readable` 만 false 로 알린다.
    """
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    right = await add_right(session, "천성경.docx")
    await add_right(session, "검색만.docx", scope_full_text=False)
    await add_right(session, "철회.docx", status="withdrawn")
    user = await login(ctx)
    created = ctx.post("/hoondok/me/highlights", json=HIGHLIGHT, headers=XHR)
    assert created.status_code == 201 and created.json()["readable"] is True

    # 권리가 닫히기 전에 남긴 형광펜 — 검색만 열린 권·철회된 권·원장에 없는 권
    session.add_all(
        [
            PassageHighlight(
                user_id=user.id,
                volume=volume,
                chunk_id="c-1",
                start_chunk_index=1,
                start_offset=0,
                end_chunk_index=1,
                end_offset=3,
                quote="말씀을",
                color=2,
            )
            for volume in ("검색만.docx", "철회.docx", "없음.docx")
        ]
    )
    await session.commit()
    items = ctx.get("/hoondok/me/highlights").json()["items"]
    assert {i["volume"]: i["readable"] for i in items} == {
        "천성경.docx": True,
        "검색만.docx": False,
        "철회.docx": False,
        "없음.docx": False,
    }
    # 기존 필드는 그대로다 — quote 를 가리는 일은 나의 기록 화면이 한다
    assert all(i["quote"] for i in items)

    # 권리를 거두면 PATCH 응답도 false
    right.scope_full_text = False
    await session.commit()
    patched = ctx.patch(f"/hoondok/me/highlights/{created.json()['id']}", json={"color": 3}, headers=XHR)
    assert patched.status_code == 200 and patched.json()["readable"] is False


# --- API-HD-027·028 admin ----------------------------------------------------


@pytest.mark.asyncio
async def test_bulk_updates_series_and_writes_one_audit_row(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    for number in ("001", "002"):
        await add_right(
            session,
            f"말씀선집   {number}권.pdf",
            book_series="father_anthology",
            status="pending",
            scope_search=False,
            scope_full_text=False,
            authority_grade="R",
        )
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", status="pending")

    result = ctx.post(
        "/admin/hoondok/content-rights/bulk",
        json={
            "book_series": "father_anthology",
            "status": "allowed",
            "scope_search": True,
            "scope_full_text": True,
            "scope_jeongseong": False,
            "authority_grade": "O1",
        },
        headers=XHR,
    )
    assert result.status_code == 200
    assert result.json() == {"book_series": "father_anthology", "updated": 2}

    rows = (await session.execute(select(ContentRight))).scalars().all()
    anthology = [r for r in rows if r.book_series == "father_anthology"]
    assert all(r.status == "allowed" and r.authority_grade == "O1" for r in anthology)
    # 다른 시리즈는 그대로
    assert [r for r in rows if r.book_series == "cheonseong_gyeong"][0].status == "pending"

    logs = (await session.execute(select(AdminAuditLog))).scalars().all()
    assert len(logs) == 1
    assert logs[0].action == "content_right.bulk" and logs[0].target_table == "content_rights"
    assert logs[0].changes["book_series"] == "father_anthology"
    assert logs[0].changes["updated"] == 2


@pytest.mark.asyncio
async def test_bulk_without_grade_preserves_grade_and_404_on_unknown_series(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx", book_series="cheonseong_gyeong", authority_grade="O1")
    body = {
        "book_series": "cheonseong_gyeong",
        "status": "withdrawn",
        "scope_search": False,
        "scope_full_text": False,
        "scope_jeongseong": False,
    }
    assert ctx.post("/admin/hoondok/content-rights/bulk", json=body, headers=XHR).status_code == 200
    row = (await session.execute(select(ContentRight))).scalars().one()
    assert row.status == "withdrawn" and row.authority_grade == "O1"  # 등급 보존

    missing = ctx.post(
        "/admin/hoondok/content-rights/bulk",
        json={**body, "book_series": "nope"},
        headers=XHR,
    )
    assert missing.status_code == 404
    assert (await session.execute(select(AdminAuditLog))).scalars().all().__len__() == 1


@pytest.mark.asyncio
async def test_series_summary_counts_and_chunk_sum(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "말씀선집   001권.pdf", book_series="father_anthology", chunk_count=100)
    await add_right(
        session,
        "말씀선집   002권.pdf",
        book_series="father_anthology",
        status="pending",
        chunk_count=200,
    )
    await add_right(session, "말씀선집   003권.pdf", book_series="father_anthology", status="withdrawn")
    await add_right(session, "미지의책.docx", book_series="unknown_series")
    await add_right(session, "시리즈없음.docx")  # book_series None → 요약에서 제외

    items = {i["series"]: i for i in ctx.get("/admin/hoondok/content-rights/series").json()["items"]}
    assert set(items) == {"father_anthology", "unknown_series"}
    anthology = items["father_anthology"]
    assert anthology["title"] == "문선명선생 말씀선집"
    assert (anthology["registered"], anthology["allowed"]) == (3, 1)
    assert (anthology["pending"], anthology["withdrawn"]) == (1, 1)
    assert anthology["chunk_count"] == 300
    assert items["unknown_series"]["title"] == "unknown_series"  # 미등록 키는 키 그대로
    assert items["unknown_series"]["chunk_count"] is None  # 전부 NULL 이면 None


def test_admin_rights_routes_require_admin_cookie():
    """관리자 쿠키 없이는 401 (test_hoondok_journey.test_admin_no_cookie_is_401 선례)."""
    client = TestClient(app)
    bulk = client.post(
        "/admin/hoondok/content-rights/bulk",
        json={
            "book_series": "father_anthology",
            "status": "allowed",
            "scope_search": True,
            "scope_full_text": True,
            "scope_jeongseong": False,
        },
        headers=XHR,
    )
    assert bulk.status_code == 401
    assert client.get("/admin/hoondok/content-rights/series").status_code == 401


# --- 리포지토리 단위 ---------------------------------------------------------


@pytest.mark.asyncio
async def test_replace_auto_sections_keeps_manual_rows(ctx: TestClient):
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    repo = LibraryRepository(session)
    session.add_all(
        [
            VolumeSection(
                volume="천성경.docx",
                position=1,
                level=1,
                title="자동 1",
                start_chunk_index=0,
                end_chunk_index=9,
                origin="auto",
            ),
            VolumeSection(
                volume="천성경.docx",
                position=2,
                level=2,
                title="수기 2",
                start_chunk_index=10,
                end_chunk_index=19,
                origin="manual",
            ),
            VolumeSection(
                volume="평화경.docx",
                position=1,
                level=1,
                title="다른 권",
                start_chunk_index=0,
                end_chunk_index=9,
                origin="auto",
            ),
        ]
    )
    await session.commit()

    await repo.replace_auto_sections(
        "천성경.docx",
        [
            VolumeSection(
                volume="천성경.docx",
                position=3,
                level=2,
                title="자동 교체",
                start_chunk_index=20,
                end_chunk_index=29,
                origin="auto",
            )
        ],
    )
    rows = await repo.list_sections("천성경.docx")
    assert [(r.position, r.title, r.origin) for r in rows] == [
        (2, "수기 2", "manual"),
        (3, "자동 교체", "auto"),
    ]
    assert len(await repo.list_sections("평화경.docx")) == 1  # 다른 권은 건드리지 않는다


@pytest.mark.asyncio
async def test_account_deletion_purges_library_rows(ctx: TestClient):
    """API-HD-011 하드 삭제가 이어 읽기·표시·형광펜을 함께 지운다 — purger 등록 확인."""
    session: AsyncSession = ctx.session  # type: ignore[attr-defined]
    await add_right(session, "천성경.docx")
    other = await login(ctx, "other@example.com")
    user = await login(ctx)  # 쿠키는 마지막 로그인(본인)
    ctx.put("/hoondok/me/reading-position/천성경.docx", json={"chunk_index": 3}, headers=XHR)
    # 북마크(`passage_marks`)도 계정 삭제 때 함께 지운다
    session.add(PassageMark(user_id=user.id, chunk_id="c-1", volume="천성경.docx", chunk_index=3, kind="bookmark"))
    await session.commit()
    assert ctx.post("/hoondok/me/highlights", json=HIGHLIGHT, headers=XHR).status_code == 201
    session.add(PassageHighlight(user_id=other.id, **HIGHLIGHT))  # 다른 사람 것은 남아야 한다
    await session.commit()

    from app.modules.hoondok.dependencies import (
        get_ask_repository,
        get_card_collection_repository,
        get_card_repository,
        get_jeongseong_closing_repository,
        get_jeongseong_repository,
        get_library_repository,
        get_meditation_record_repository,
        get_meditation_share_repository,
        get_mission_repository,
        get_note_repository,
        get_notification_repository,
        get_public_question_repository,
        get_read_range_repository,
        get_recent_search_repository,
        get_user_personal_repository,
        get_user_prefs_repository,
        get_weekly_bookmark_repository,
    )

    class _Noop:
        async def delete_for_user(self, _user_id) -> None:  # 이 테스트는 서고 테이블만 만든다
            return None

    app.dependency_overrides[get_library_repository] = lambda: LibraryRepository(session)
    app.dependency_overrides[get_mission_repository] = lambda: _Noop()
    app.dependency_overrides[get_jeongseong_repository] = lambda: _Noop()
    app.dependency_overrides[get_notification_repository] = lambda: _Noop()
    app.dependency_overrides[get_card_repository] = lambda: _Noop()
    app.dependency_overrides[get_public_question_repository] = lambda: _Noop()
    app.dependency_overrides[get_ask_repository] = lambda: _Noop()
    app.dependency_overrides[get_meditation_share_repository] = lambda: _Noop()  # 훈독 나눔 purger (DEC-PWA-031)
    app.dependency_overrides[get_meditation_record_repository] = lambda: (
        _Noop()
    )  # 네 단계 훈독 기록 purger (API-HD-094)
    app.dependency_overrides[get_jeongseong_closing_repository] = lambda: _Noop()  # 정성 맺기 purger (API-HD-097)
    app.dependency_overrides[get_card_collection_repository] = lambda: _Noop()  # 나만의 모음 purger (API-HD-100)
    app.dependency_overrides[get_note_repository] = lambda: _Noop()  # 한 줄 기록 purger (API-HD-113)
    app.dependency_overrides[get_read_range_repository] = lambda: _Noop()  # 읽음 표시 purger (API-HD-118)
    app.dependency_overrides[get_user_prefs_repository] = lambda: _Noop()  # 화면 설정 purger (API-HD-120)
    app.dependency_overrides[get_recent_search_repository] = lambda: _Noop()  # 최근 검색 purger (API-HD-122)
    app.dependency_overrides[get_user_personal_repository] = lambda: _Noop()  # 맞춤 첫 말씀 답 purger (API-HD-126)
    app.dependency_overrides[get_weekly_bookmark_repository] = lambda: _Noop()  # 이번 주 책갈피 purger (ENT-HD-039)
    try:
        assert ctx.delete("/hoondok/auth/me", headers=XHR).status_code == 204
    finally:
        for provider in (
            get_library_repository,
            get_mission_repository,
            get_jeongseong_repository,
            get_notification_repository,
            get_card_repository,
            get_public_question_repository,
            get_ask_repository,
            get_meditation_share_repository,
            get_meditation_record_repository,
            get_jeongseong_closing_repository,
            get_card_collection_repository,
            get_note_repository,
            get_note_repository,
            get_read_range_repository,
            get_user_prefs_repository,
            get_recent_search_repository,
            get_user_personal_repository,
            get_weekly_bookmark_repository,
        ):
            app.dependency_overrides.pop(provider, None)

    assert (await session.execute(select(ReadingPosition))).scalars().all() == []
    assert (await session.execute(select(PassageMark))).scalars().all() == []
    remaining = (await session.execute(select(PassageHighlight))).scalars().all()
    assert [row.user_id for row in remaining] == [other.id]
    refreshed = await session.get(User, user.id)
    assert refreshed is not None and refreshed.deleted_at is not None
