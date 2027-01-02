"""훈독 API-HD-011 계정 삭제 — deleted_at 소프트 삭제 + 이메일 익명화 + 훈독 기록·로그인 수단 하드 삭제 · 204 + 쿠키 삭제 · 403/401 · 같은 이메일 재생성.

가입 API 는 닫혔다(410). 계정은 저장소에 직접 만들고 issue_token 쿠키를 건다.
"""

from __future__ import annotations

import asyncio
import uuid
from datetime import date
from unittest.mock import MagicMock

import pytest
from fastapi import HTTPException
from fastapi.testclient import TestClient
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.main import app
from app.modules.admin.auth import create_access_token, hash_password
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
from app.modules.hoondok.models import ClientErrorEvent, JeongseongPeriod, JeongseongReading, MissionLog
from app.modules.hoondok.practice.repository import JeongseongRepository, MissionLogRepository
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow  # noqa: F401 — 별 조건이 읽는 표를 metadata 에 올린다
from app.modules.identity.dependencies import COOKIE_NAME, get_identity_repository, get_user_identity_repository
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.repository import UserRepository
from app.modules.identity.schemas import LoginRequest
from app.modules.identity.service import IdentityService

TODAY = date(2026, 9, 19)
XHR = {"X-Requested-With": "XMLHttpRequest"}
ME = "/hoondok/auth/me"


def _new_user(email: str, password: str = "password1", display_name: str = "효진") -> User:
    return User(email=email, password_hash=hash_password(password), display_name=display_name)


# --- service (aiosqlite, 실제 리포) -----------------------------------------------


@pytest.fixture
async def session():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                User.__table__,
                UserIdentity.__table__,
                MissionLog.__table__,
                JeongseongPeriod.__table__,
                JeongseongReading.__table__,
                ClientErrorEvent.__table__,
                SQLModel.metadata.tables["hoondok_rule_cutovers"],
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    try:
        yield session
    finally:
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_delete_account_sets_deleted_at_anonymizes_email_and_blocks_login(session: AsyncSession):
    users = UserRepository(session)
    service = IdentityService(users)
    user = await users.create(_new_user("Del@Example.com"))
    # 구글 연결 계정과 같은 상태 — 로그인 수단을 지우고 해시도 비운다
    session.add(
        UserIdentity(
            user_id=user.id, provider="google", issuer="https://accounts.google.com", subject="g-1", client_id="cid"
        )
    )
    await session.commit()

    await service.delete_account(user, purgers=[])

    fetched = await users.get_by_id(user.id)
    assert fetched is not None and fetched.deleted_at is not None
    assert fetched.email == f"deleted:{user.id}"
    assert fetched.display_name == ""
    assert fetched.password_hash is None
    assert (await session.execute(select(UserIdentity))).first() is None  # 같은 구글 계정으로 다시 가입할 수 있다
    assert await users.get_by_email("del@example.com") is None
    with pytest.raises(HTTPException) as exc:
        await service.login(LoginRequest(email="del@example.com", password="password1"))
    assert exc.value.status_code == 401


@pytest.mark.asyncio
async def test_delete_account_purges_hoondok_rows_in_same_commit(session: AsyncSession):
    """실 리포로 하드 삭제 + 다른 사용자 데이터 보존. purger 는 커밋하지 않고 users.save 커밋에 묶인다."""
    users, missions, periods = UserRepository(session), MissionLogRepository(session), JeongseongRepository(session)
    service = IdentityService(users)
    me = await users.create(_new_user("me@example.com"))
    other = await users.create(_new_user("other@example.com"))
    for u in (me, other):
        await missions.create(MissionLog(user_id=u.id, mission_date=TODAY, kind="read"))
        period = await periods.create(JeongseongPeriod(user_id=u.id, topic="감사", duration_days=7, started_on=TODAY))
        session.add(
            JeongseongReading(
                period_id=period.id,
                reading_date=TODAY,
                volume="v",
                chunk_id="1",
                body="말씀",
                title="제목",
                work_title="저작물",
            )
        )
        session.add(ClientErrorEvent(user_id=u.id, kind="api_5xx", message="API 서비스 오류", path="/hoondok/search"))
        await session.commit()

    await service.delete_account(me, purgers=[missions, periods])

    assert await missions.list_dates(me.id, "read") == [] and await periods.get_active(me.id) is None
    assert await missions.list_dates(other.id, "read") == [TODAY] and await periods.get_active(other.id) is not None
    assert (await users.get_by_id(me.id)).deleted_at is not None
    assert (await users.get_by_id(other.id)).deleted_at is None
    assert len((await session.execute(select(JeongseongReading))).scalars().all()) == 1
    errors = (await session.execute(select(ClientErrorEvent))).scalars().all()
    assert len(errors) == 1 and errors[0].user_id == other.id
    # 같은 이메일로 재가입 — unique 인덱스 충돌 없음
    again = await users.create(_new_user("me@example.com", password="password2"))
    assert again.id != me.id and again.email == "me@example.com"


@pytest.mark.asyncio
async def test_delete_account_partial_failure_leaves_nothing_deleted(session: AsyncSession):
    """purger 중간 실패 — 예외가 전파되고 users.save 커밋에 닿지 못하므로 앞선 DELETE 도 남지 않는다."""

    class _FailingPurger:
        async def delete_for_user(self, user_id: uuid.UUID) -> None:
            raise RuntimeError("purge 실패")

    users, missions, periods = UserRepository(session), MissionLogRepository(session), JeongseongRepository(session)
    service = IdentityService(users)
    me = await users.create(_new_user("boom@example.com"))
    await missions.create(MissionLog(user_id=me.id, mission_date=TODAY, kind="read"))
    await periods.create(JeongseongPeriod(user_id=me.id, topic="감사", duration_days=7, started_on=TODAY))

    with pytest.raises(RuntimeError):
        await service.delete_account(me, purgers=[missions, _FailingPurger(), periods])

    # 커밋 없이 끝난 트랜잭션은 close 에서 롤백된다 — 같은 연결(StaticPool)로 다시 읽어 실제 DB 상태를 본다
    await session.close()
    refetched = await users.get_by_id(me.id)
    assert refetched is not None and refetched.deleted_at is None and refetched.email == "boom@example.com"
    assert await missions.list_dates(me.id, "read") == [TODAY]
    assert await periods.get_active(me.id) is not None  # 실패 뒤 purger 는 아예 실행되지 않았다


# --- router (인메모리 fake) -------------------------------------------------------


class _MemoryUsers:
    def __init__(self) -> None:
        self.users: dict[uuid.UUID, User] = {}
        self.session = MagicMock()

    async def release(self) -> None:
        """실제 저장소는 여기서 커넥션을 돌려준다."""

    async def get_by_email(self, email: str) -> User | None:
        email = email.strip().lower()
        return next((u for u in self.users.values() if u.email == email), None)

    async def get_for_update(self, user_id: uuid.UUID):
        return await self.get_by_id(user_id)

    async def get_by_id(self, user_id: uuid.UUID) -> User | None:
        return self.users.get(user_id)

    async def create(self, user: User) -> User:
        user.email = user.email.strip().lower()
        self.users[user.id] = user
        return user

    async def save(self, user: User) -> User:
        self.users[user.id] = user
        return user


class _MemoryIdentities:
    """로그인 수단 저장소 fake — 이 파일은 DB 없이 라우터 배선만 본다. 실제 삭제는 위 service 테스트가 실 리포로 본다."""

    def __init__(self) -> None:
        self.purged: list[uuid.UUID] = []
        self.session = MagicMock()

    async def delete_for_user(self, user_id) -> None:
        self.purged.append(user_id)

    async def list_for_user(self, user_id) -> list:
        return []


class _FakeLogs:
    def __init__(self) -> None:
        self.rows: set[tuple] = set()
        self.session = MagicMock()

    async def create(self, log: MissionLog) -> MissionLog:
        key = (log.user_id, log.mission_date, log.kind)
        if key in self.rows:
            raise IntegrityError("dup", None, Exception("uq"))
        self.rows.add(key)
        return log

    async def list_dates(self, user_id, kind):
        return sorted(d for u, d, k in self.rows if u == user_id and k == kind)

    async def list_star_dates(self, user_id):
        # 전환일 행 없음 = 옛 기준(훈독하기·말씀 읽기·네 단계 훈독)
        return sorted({d for u, d, k in self.rows if u == user_id and k in ("read", "study", "meditate")})

    async def delete_for_user(self, user_id) -> None:
        self.rows = {r for r in self.rows if r[0] != user_id}


class _FakePeriods:
    def __init__(self) -> None:
        self.rows: dict[uuid.UUID, JeongseongPeriod] = {}
        self.session = MagicMock()

    async def get_active(self, user_id):
        return next((p for p in self.rows.values() if p.user_id == user_id and p.status == "active"), None)

    async def create(self, period: JeongseongPeriod) -> JeongseongPeriod:
        self.rows[period.id] = period
        return period

    async def save(self, period: JeongseongPeriod) -> JeongseongPeriod:
        self.rows[period.id] = period
        return period

    async def delete_for_user(self, user_id) -> None:
        self.rows = {k: p for k, p in self.rows.items() if p.user_id != user_id}


class _FakeNotifications:
    """알림 설정·푸시 구독 purger (PLAN-HD-006). 이 파일은 DB 없이 라우터 배선만 본다."""

    def __init__(self) -> None:
        self.purged: list[uuid.UUID] = []
        self.session = MagicMock()

    async def delete_for_user(self, user_id) -> None:
        self.purged.append(user_id)


class _FakeLibrary:
    """이어 읽기·단락 표시 purger (PLAN-HD-007). 이 파일은 DB 없이 라우터 배선만 본다."""

    def __init__(self) -> None:
        self.purged: list[uuid.UUID] = []
        self.session = MagicMock()

    async def delete_for_user(self, user_id) -> None:
        self.purged.append(user_id)


class _FakeCards:
    """나의 책갈피 purger (PLAN-HD-012). 실제 삭제는 test_hoondok_cards.py 가 실 리포로 본다."""

    def __init__(self) -> None:
        self.purged: list[uuid.UUID] = []
        self.session = MagicMock()

    async def delete_for_user(self, user_id) -> None:
        self.purged.append(user_id)


@pytest.fixture
def client():
    users, logs, periods = _MemoryUsers(), _FakeLogs(), _FakePeriods()
    notifications, library = _FakeNotifications(), _FakeLibrary()
    identities = _MemoryIdentities()
    app.dependency_overrides[get_identity_repository] = lambda: users
    app.dependency_overrides[get_user_identity_repository] = lambda: identities
    app.dependency_overrides[get_mission_repository] = lambda: logs
    app.dependency_overrides[get_jeongseong_repository] = lambda: periods
    app.dependency_overrides[get_notification_repository] = lambda: notifications
    app.dependency_overrides[get_library_repository] = lambda: library
    cards = _FakeCards()
    app.dependency_overrides[get_card_repository] = lambda: cards
    app.dependency_overrides[get_public_question_repository] = lambda: _FakeCards()  # 공개 질문 purger (DEC-PWA-025)
    app.dependency_overrides[get_ask_repository] = lambda: _FakeCards()  # AI 질문 purger (DEC-PWA-025 2차)
    app.dependency_overrides[get_meditation_share_repository] = lambda: _FakeCards()  # 훈독 나눔 purger (DEC-PWA-031)
    meditation_records = (
        _FakeCards()
    )  # 네 단계 훈독 기록 purger (API-HD-094). 실제 삭제는 test_hoondok_meditation_record.py
    app.dependency_overrides[get_meditation_record_repository] = lambda: meditation_records
    jeongseong_closings = _FakeCards()  # 정성 맺기 purger (API-HD-097). 실제 삭제는 test_hoondok_jeongseong_closings.py
    app.dependency_overrides[get_jeongseong_closing_repository] = lambda: jeongseong_closings
    card_collections = _FakeCards()  # 나만의 모음 purger (API-HD-100). 실제 삭제는 test_hoondok_collections.py
    app.dependency_overrides[get_card_collection_repository] = lambda: card_collections
    notes = _FakeCards()  # 한 줄 기록 purger (API-HD-113). 실제 삭제는 test_hoondok_notes.py
    app.dependency_overrides[get_note_repository] = lambda: notes
    read_ranges = _FakeCards()  # 읽음 표시 purger (API-HD-118). 실제 삭제는 test_hoondok_read_ranges.py
    app.dependency_overrides[get_read_range_repository] = lambda: read_ranges
    user_prefs = _FakeCards()  # 화면 설정 purger (API-HD-120). 실제 삭제는 test_hoondok_user_prefs.py
    app.dependency_overrides[get_user_prefs_repository] = lambda: user_prefs
    recent_searches = _FakeCards()  # 최근 검색 purger (API-HD-122). 실제 삭제는 test_hoondok_recent_searches.py
    app.dependency_overrides[get_recent_search_repository] = lambda: recent_searches
    user_personal = _FakeCards()  # 맞춤 첫 말씀 답 purger (API-HD-126). 실제 삭제는 test_hoondok_user_personal.py
    app.dependency_overrides[get_user_personal_repository] = lambda: user_personal
    weekly_bookmarks = _FakeCards()  # 이번 주 책갈피 purger (ENT-HD-039). 실제 삭제는 test_hoondok_weekly_bookmark.py
    app.dependency_overrides[get_weekly_bookmark_repository] = lambda: weekly_bookmarks
    try:
        c = TestClient(app)
        c.users, c.logs, c.periods = users, logs, periods  # type: ignore[attr-defined]
        c.notifications, c.library, c.identities = notifications, library, identities  # type: ignore[attr-defined]
        c.meditation_records = meditation_records  # type: ignore[attr-defined]
        c.jeongseong_closings = jeongseong_closings  # type: ignore[attr-defined]
        c.card_collections = card_collections  # type: ignore[attr-defined]
        c.notes = notes  # type: ignore[attr-defined]
        c.read_ranges = read_ranges  # type: ignore[attr-defined]
        c.user_prefs, c.recent_searches = user_prefs, recent_searches  # type: ignore[attr-defined]
        c.user_personal = user_personal  # type: ignore[attr-defined]
        yield c
    finally:
        for dep in (
            get_identity_repository,
            get_user_identity_repository,
            get_mission_repository,
            get_jeongseong_repository,
            get_notification_repository,
            get_library_repository,
            get_card_repository,
            get_public_question_repository,
            get_ask_repository,
            get_meditation_share_repository,
            get_meditation_record_repository,
            get_jeongseong_closing_repository,
            get_card_collection_repository,
            get_note_repository,
            get_read_range_repository,
            get_user_prefs_repository,
            get_recent_search_repository,
            get_user_personal_repository,
            get_weekly_bookmark_repository,
        ):
            app.dependency_overrides.pop(dep, None)


def _join(client: TestClient, email: str = "new@example.com") -> dict:
    """가입 API 가 닫혔으므로 저장소에 직접 만들고 세션 쿠키를 건다."""
    user = asyncio.run(client.users.create(_new_user(email, display_name="새벽")))  # type: ignore[attr-defined]
    client.cookies.set(COOKIE_NAME, IdentityService.issue_token(user))
    return {"id": str(user.id), "email": user.email, "display_name": user.display_name}


def test_delete_me_204_clears_cookie_then_me_401(client: TestClient):
    user = _join(client)
    assert client.get(ME).status_code == 200

    deleted = client.delete(ME, headers=XHR)
    assert deleted.status_code == 204, deleted.text
    cookie = deleted.headers["set-cookie"]
    assert cookie.startswith(f"{COOKIE_NAME}=") and "Max-Age=0" in cookie
    # 발급 때와 같은 Path·HttpOnly 여야 브라우저가 같은 쿠키로 인식해 실제로 지운다
    assert "Path=/" in cookie and "HttpOnly" in cookie
    assert client.get(ME).status_code == 401

    # 삭제 전 발급된 토큰을 다시 넣어도 deleted_at 으로 거른다 — 소프트 삭제가 세션 차단을 겸한다
    client.cookies.set(COOKIE_NAME, IdentityService.issue_token(client.users.users[uuid.UUID(user["id"])]))
    assert client.get(ME).status_code == 401
    login = client.post("/hoondok/auth/login", json={"email": "new@example.com", "password": "password1"}, headers=XHR)
    assert login.status_code == 401


def test_delete_me_requires_xhr_header_and_cookie(client: TestClient):
    assert client.delete(ME, headers=XHR).status_code == 401  # 쿠키 없음
    admin = create_access_token({"sub": str(uuid.uuid4()), "role": "admin", "email": "admin@test.com"})
    client.cookies.set("admin_token", admin)
    assert client.delete(ME, headers=XHR).status_code == 401  # admin_token 만

    client.cookies.clear()
    _join(client)
    assert client.delete(ME).status_code == 403  # CSRF 헤더 없음
    assert client.get(ME).status_code == 200  # 계정은 그대로
    assert client.delete(ME, headers=XHR).status_code == 204


def test_delete_me_removes_mission_logs_and_jeongseong(client: TestClient):
    me = _join(client, "me@example.com")
    me_id = uuid.UUID(me["id"])
    assert client.post("/hoondok/missions/read/complete", headers=XHR).status_code == 201
    assert client.post("/hoondok/missions/pray/complete", headers=XHR).status_code == 201
    assert (
        client.post("/hoondok/me/jeongseong", json={"topic": "감사", "duration_days": 7}, headers=XHR).status_code
        == 201
    )
    # 다른 사용자 데이터는 남아야 한다
    other_id = uuid.uuid4()
    client.logs.rows.add((other_id, TODAY, "read"))
    client.periods.rows[uuid.uuid4()] = JeongseongPeriod(
        user_id=other_id, topic="다른", duration_days=7, started_on=TODAY
    )
    assert len(client.logs.rows) == 3 and len(client.periods.rows) == 2

    assert client.delete(ME, headers=XHR).status_code == 204

    assert client.logs.rows == {(other_id, TODAY, "read")}
    assert [p.user_id for p in client.periods.rows.values()] == [other_id]
    assert client.notifications.purged == [me_id]  # 알림 설정·푸시 구독도 같은 삭제에 묶인다
    assert client.library.purged == [me_id]  # 이어 읽기·단락 표시도 함께 지운다 (PLAN-HD-007)
    assert client.meditation_records.purged == [me_id]  # 네 단계 훈독 진행도 함께 지운다 (API-HD-094)
    assert client.jeongseong_closings.purged == [me_id]  # 정성 맺기도 함께 지운다 (API-HD-097)
    assert client.card_collections.purged == [me_id]  # 나만의 모음·담은 항목도 함께 지운다 (API-HD-100)
    assert client.notes.purged == [me_id]  # 오늘의 한 줄·마음 한 장 한 줄도 함께 지운다 (API-HD-113)
    assert client.read_ranges.purged == [me_id]  # 읽음 표시도 함께 지운다 (API-HD-118)
    assert client.user_prefs.purged == [me_id]  # 화면 설정도 함께 지운다 (API-HD-120)
    assert client.recent_searches.purged == [me_id]  # 최근 검색도 함께 지운다 (API-HD-122)
    assert client.user_personal.purged == [me_id]  # 맞춤 첫 말씀 답도 함께 지운다 (API-HD-126)
    stored = client.users.users[me_id]
    assert stored.deleted_at is not None and stored.email == f"deleted:{me_id}"


def test_same_email_can_be_created_again_after_delete(client: TestClient):
    first = _join(client, "Again@Example.com")
    assert client.delete(ME, headers=XHR).status_code == 204
    assert client.identities.purged == [uuid.UUID(first["id"])]  # type: ignore[attr-defined]
    assert client.users.users[uuid.UUID(first["id"])].password_hash is None  # type: ignore[attr-defined]

    second = _join(client, "again@example.com")
    assert second["id"] != first["id"] and second["email"] == "again@example.com"
    assert client.get(ME).json()["user"]["id"] == second["id"]
    # 삭제된 계정은 익명화된 이메일로 남고, 새 계정만 그 주소를 쓴다
    emails = sorted(u.email for u in client.users.users.values())
    assert emails == sorted([f"deleted:{first['id']}", "again@example.com"])
