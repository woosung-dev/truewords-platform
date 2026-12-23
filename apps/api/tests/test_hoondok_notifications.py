"""훈독 알림 API-HD-019~022 — VAPID 게이트 · 설정 upsert · 구독 endpoint upsert/소유 이전 · 해지 멱등 · CSRF/401."""

from __future__ import annotations

import uuid
from datetime import time

import pytest
from fastapi.testclient import TestClient
from pydantic import SecretStr
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession, create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel, select

from app.core.config import settings
from app.main import app
from app.modules.hoondok.dependencies import get_notification_repository
from app.modules.hoondok.models import NotificationPreference, PushSubscription
from app.modules.hoondok.notify.notifications_repository import NotificationRepository
from app.modules.hoondok.notify.notifications_service import MAX_DEVICES
from app.modules.identity.dependencies import COOKIE_NAME, get_identity_repository
from app.modules.identity.models import User, UserIdentity
from app.modules.identity.service import IdentityService

XHR = {"X-Requested-With": "XMLHttpRequest"}
ENDPOINT = "https://fcm.googleapis.com/fcm/send/abc123"
CONFIG = "/hoondok/push/config"
PREFS = "/hoondok/me/notifications"
PUSH = "/hoondok/me/push"


def _subscription(endpoint: str = ENDPOINT, **keys: str) -> dict:
    return {
        "endpoint": endpoint,
        "keys": {"p256dh": keys.get("p256dh", "BPk1"), "auth": keys.get("auth", "auth1")},
        "user_agent": keys.get("user_agent"),
    }


@pytest.fixture
def push_on(monkeypatch):
    """conftest 의 기본 OFF 를 덮어 VAPID 3값을 채운다."""
    monkeypatch.setattr(settings, "hoondok_vapid_public_key", "BTestPublicKey")
    monkeypatch.setattr(settings, "hoondok_vapid_private_key", SecretStr("test-private"))
    monkeypatch.setattr(settings, "hoondok_vapid_subject", "mailto:admin@example.com")


# --- repository (aiosqlite) ---------------------------------------------------


@pytest.fixture
async def repo():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                User.__table__,
                UserIdentity.__table__,
                NotificationPreference.__table__,
                PushSubscription.__table__,
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    try:
        yield NotificationRepository(session)
    finally:
        await session.close()
        await engine.dispose()


@pytest.mark.asyncio
async def test_repo_endpoint_is_unique_across_users(repo: NotificationRepository):
    await repo.save_subscription(PushSubscription(user_id=uuid.uuid4(), endpoint=ENDPOINT, p256dh="a", auth="b"))
    with pytest.raises(IntegrityError):
        await repo.save_subscription(PushSubscription(user_id=uuid.uuid4(), endpoint=ENDPOINT, p256dh="c", auth="d"))
    # 롤백된 세션은 재사용 가능해야 한다 — 다른 endpoint 는 그대로 저장된다.
    other = await repo.save_subscription(
        PushSubscription(user_id=uuid.uuid4(), endpoint=ENDPOINT + "-2", p256dh="c", auth="d")
    )
    assert (await repo.get_by_endpoint(ENDPOINT + "-2")).id == other.id


@pytest.mark.asyncio
async def test_repo_delete_for_user_clears_both_tables(repo: NotificationRepository):
    mine, other = uuid.uuid4(), uuid.uuid4()
    for user_id, endpoint in ((mine, ENDPOINT), (other, ENDPOINT + "-2")):
        await repo.save_subscription(PushSubscription(user_id=user_id, endpoint=endpoint, p256dh="a", auth="b"))
        await repo.save_preference(NotificationPreference(user_id=user_id, read_enabled=True))

    await repo.delete_for_user(mine)
    await repo.session.commit()

    assert await repo.count_subscriptions(mine) == 0 and await repo.get_preference(mine) is None
    assert await repo.count_subscriptions(other) == 1 and await repo.get_preference(other) is not None


# --- router -------------------------------------------------------------------


@pytest.fixture
async def client():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                User.__table__,
                UserIdentity.__table__,
                NotificationPreference.__table__,
                PushSubscription.__table__,
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    me = User(email="me@example.com", password_hash="x", display_name="효진")
    other = User(email="other@example.com", password_hash="x", display_name="지훈")
    session.add_all([me, other])
    await session.commit()

    class _Users:
        async def get_by_id(self, user_id):
            return await session.get(User, user_id)

    app.dependency_overrides[get_identity_repository] = lambda: _Users()
    app.dependency_overrides[get_notification_repository] = lambda: NotificationRepository(session)
    try:
        c = TestClient(app)
        c.me, c.other, c.session = me, other, session  # type: ignore[attr-defined]
        yield c
    finally:
        app.dependency_overrides.pop(get_identity_repository, None)
        app.dependency_overrides.pop(get_notification_repository, None)
        await session.close()
        await engine.dispose()


def _login(client: TestClient, user: User) -> None:
    client.cookies.set(COOKIE_NAME, IdentityService.issue_token(user))


def test_push_config_reports_disabled_without_vapid(client: TestClient):
    assert client.get(CONFIG).json() == {"enabled": False, "public_key": None}


def test_push_config_exposes_only_public_key(client: TestClient, push_on):
    assert client.get(CONFIG).json() == {"enabled": True, "public_key": "BTestPublicKey"}


def test_subscribe_rejected_with_409_when_push_disabled(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.post(PUSH, json=_subscription(), headers=XHR)
    assert res.status_code == 409
    assert res.json()["error_code"] == "PUSH_DISABLED"


def test_endpoints_require_login(client: TestClient, push_on):
    assert client.get(PREFS).status_code == 401
    assert client.put(PREFS, json={"read_enabled": True}, headers=XHR).status_code == 401
    assert client.post(PUSH, json=_subscription(), headers=XHR).status_code == 401
    assert client.delete(f"{PUSH}?endpoint={ENDPOINT}", headers=XHR).status_code == 401


def test_state_changing_endpoints_require_csrf_header(client: TestClient, push_on):
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.put(PREFS, json={"read_enabled": True}).status_code == 403
    assert client.post(PUSH, json=_subscription()).status_code == 403
    assert client.delete(f"{PUSH}?endpoint={ENDPOINT}").status_code == 403


def test_csrf_dependency_is_declared_on_every_mutating_route():
    """경로 의존성 누락을 라우트 정의 수준에서 잠근다 (tests/test_admin_user_status.py 선례)."""
    from route_helpers import dependency_callables, iter_api_routes

    from app.modules.identity.dependencies import verify_csrf

    mutating = {
        ("PUT", "/hoondok/me/notifications"),
        ("POST", "/hoondok/me/push"),
        ("DELETE", "/hoondok/me/push"),
    }
    found = set()
    for route, inherited in iter_api_routes(app):
        for method in getattr(route, "methods", None) or set():
            key = (method, getattr(route, "path", None))
            if key in mutating:
                assert verify_csrf in dependency_callables(route, inherited), f"{key} 에 verify_csrf 누락"
                found.add(key)
    assert found == mutating


def test_preferences_default_then_replace(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.get(PREFS).json() == {
        "read_enabled": False,
        "read_time": "06:00",
        "subscription_count": 0,
    }
    saved = client.put(PREFS, json={"read_enabled": True, "read_time": "21:30"}, headers=XHR)
    assert saved.status_code == 200, saved.text
    expected = {
        "read_enabled": True,
        "read_time": "21:30",
        "subscription_count": 0,
    }
    assert saved.json() == expected
    assert client.get(PREFS).json() == expected
    # 전체 교체 — 두 번째 PUT 이 앞의 값을 덮는다
    again = client.put(PREFS, json={"read_enabled": False}, headers=XHR)
    assert again.json()["read_time"] == "06:00"


@pytest.mark.parametrize("value", ["6:00", "25:00", "06:00:00", "06:60", "", "아침"])
def test_read_time_must_be_zero_padded_hh_mm(client: TestClient, value: str):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.put(PREFS, json={"read_enabled": True, "read_time": value}, headers=XHR)
    assert res.status_code == 422


def test_removed_lock_screen_field_from_old_client_is_ignored(client: TestClient):
    """2026-09-28 에 없앤 잠금 화면 문구 필드 — 이전 화면이 보내도 422 없이 저장하고 응답에 싣지 않는다."""
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.put(PREFS, json={"read_enabled": True, "lock_screen_level": "faith"}, headers=XHR)
    assert res.status_code == 200, res.text
    assert res.json() == {"read_enabled": True, "read_time": "06:00", "subscription_count": 0}


def test_other_unknown_fields_are_still_422(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.put(PREFS, json={"read_enabled": True, "quiet_hours": "22-06"}, headers=XHR)
    assert res.status_code == 422


@pytest.mark.asyncio
async def test_subscribe_upserts_by_endpoint_and_transfers_ownership(client: TestClient, push_on):
    _login(client, client.me)  # type: ignore[attr-defined]
    first = client.post(PUSH, json=_subscription(user_agent="Mozilla/5.0"), headers=XHR)
    assert first.status_code == 201, first.text
    assert set(first.json()) == {"id", "endpoint", "created_at"}
    assert first.json()["endpoint"] == ENDPOINT

    # 같은 endpoint 재등록 — 행이 늘지 않고 키만 갱신된다
    second = client.post(PUSH, json=_subscription(p256dh="BPk2"), headers=XHR)
    assert second.status_code == 201 and second.json()["id"] == first.json()["id"]
    assert client.get(PREFS).json()["subscription_count"] == 1

    # 같은 기기를 다른 계정이 구독 — 소유가 옮겨간다
    _login(client, client.other)  # type: ignore[attr-defined]
    moved = client.post(PUSH, json=_subscription(p256dh="BPk3"), headers=XHR)
    assert moved.status_code == 201 and moved.json()["id"] == first.json()["id"]
    assert client.get(PREFS).json()["subscription_count"] == 1
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.get(PREFS).json()["subscription_count"] == 0

    session: AsyncSession = client.session  # type: ignore[attr-defined]
    rows = (await session.execute(select(PushSubscription))).scalars().all()
    assert len(rows) == 1 and rows[0].p256dh == "BPk3" and rows[0].failed_count == 0


def test_subscribe_rejects_oversized_endpoint(client: TestClient, push_on):
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.post(PUSH, json=_subscription("https://fcm.googleapis.com/" + "x" * 2049), headers=XHR)
    assert res.status_code == 422


@pytest.mark.parametrize(
    "endpoint",
    [
        "http://fcm.googleapis.com/fcm/send/abc",
        "https://127.0.0.1:6333/collections",
        "https://10.0.0.5/x",
        "https://localhost/x",
        "https://qdrant.internal/x",
        "not-a-url",
        # 검사는 fcm 으로, 실제 발송 클라이언트는 앞의 호스트로 읽던 주소
        "https://evil.example\\@fcm.googleapis.com/x",
        "https://user:pw@fcm.googleapis.com/x",
        "https://fcm.googleapis.com/a b",
        "https://fcm.googleapis.com/a\nb",
        # 보안 점검 push-endpoint-ssrf-dns-redirect 회귀 — 호스트 문자열 차단 목록을 비껴가던 주소
        "https://backend:8080/health",
        "https://qdrant:6333/collections",
        "https://127.0.0.1.nip.io/x",
        "https://2130706433/x",
        "https://fcm.googleapis.com.evil.example/x",
        "https://evilfcm.googleapis.com.example/x",
        "https://fcm.googleapis.com:8443/x",
    ],
)
def test_subscribe_rejects_non_public_https_endpoint(client: TestClient, push_on, endpoint: str):
    """발송기가 VM 안에서 POST 하는 URL 이다 — 내부 주소는 blind SSRF 가 된다."""
    _login(client, client.me)  # type: ignore[attr-defined]
    res = client.post(PUSH, json=_subscription(endpoint), headers=XHR)
    assert res.status_code == 422


@pytest.mark.parametrize(
    "endpoint",
    [
        "https://fcm.googleapis.com/fcm/send/abc",
        "https://jmt17.google.com/fcm/send/abc",  # Aside 등 Google API 키 없는 Chromium
        "https://updates.push.services.mozilla.com/wpush/v2/abc",
        "https://web.push.apple.com/QAbc",
        "https://wns2-par02p.notify.windows.com/w/?token=abc",
    ],
)
def test_subscribe_accepts_browser_push_services(client: TestClient, push_on, endpoint: str):
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.post(PUSH, json=_subscription(endpoint), headers=XHR).status_code == 201


def test_subscriptions_per_account_are_capped_and_newest_stay(client: TestClient, push_on):
    """등록을 되풀이해 발송 시간을 늘리지 못한다. 넘치면 오래된 기기부터 빠지고 방금 등록한 기기는 남는다."""
    _login(client, vars(client)["me"])
    endpoints = [f"https://fcm.googleapis.com/fcm/send/{i}" for i in range(MAX_DEVICES + 3)]
    saved = [client.post(PUSH, json=_subscription(endpoint), headers=XHR) for endpoint in endpoints]
    assert {res.status_code for res in saved} == {201}
    assert client.get(PREFS).json()["subscription_count"] == MAX_DEVICES
    again = client.post(PUSH, json=_subscription(endpoints[-1]), headers=XHR)
    assert again.json()["id"] == saved[-1].json()["id"]


def test_subscribe_truncates_long_user_agent(client: TestClient, push_on):
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.post(PUSH, json=_subscription(user_agent="U" * 400), headers=XHR).status_code == 201
    over = client.post(
        PUSH, json=_subscription("https://fcm.googleapis.com/fcm/send/2", user_agent="U" * 401), headers=XHR
    )
    assert over.status_code == 422  # 400자 초과는 받지 않는다


@pytest.mark.asyncio
async def test_delete_only_removes_own_subscription_and_is_idempotent(client: TestClient, push_on):
    _login(client, client.me)  # type: ignore[attr-defined]
    client.post(PUSH, json=_subscription(), headers=XHR)

    # 남의 구독 endpoint 로 요청해도 204 지만 행은 남는다
    _login(client, client.other)  # type: ignore[attr-defined]
    assert client.delete(f"{PUSH}?endpoint={ENDPOINT}", headers=XHR).status_code == 204
    _login(client, client.me)  # type: ignore[attr-defined]
    assert client.get(PREFS).json()["subscription_count"] == 1

    assert client.delete(f"{PUSH}?endpoint={ENDPOINT}", headers=XHR).status_code == 204
    assert client.get(PREFS).json()["subscription_count"] == 0
    # 없는 endpoint 도 204
    assert client.delete(f"{PUSH}?endpoint=https://nope", headers=XHR).status_code == 204


@pytest.mark.asyncio
async def test_preference_read_time_persists_as_time_column(client: TestClient):
    _login(client, client.me)  # type: ignore[attr-defined]
    client.put(PREFS, json={"read_enabled": True, "read_time": "05:45"}, headers=XHR)
    session: AsyncSession = client.session  # type: ignore[attr-defined]
    row = (await session.execute(select(NotificationPreference))).scalars().one()
    assert row.read_time == time(5, 45) and row.read_enabled is True


def test_client_errors_accept_push_subscribe_kind(client: TestClient):
    from app.modules.hoondok.reading.journey_schemas import ClientErrorInput

    parsed = ClientErrorInput(kind="push_subscribe", path="/hoondok/settings")
    assert parsed.kind == "push_subscribe"


@pytest.mark.asyncio
async def test_account_deletion_purges_notification_rows():
    """API-HD-011 계정 삭제가 두 테이블을 함께 비운다 — purger 등록 확인(실 리포·실 라우터)."""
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
        get_public_question_repository,
        get_read_range_repository,
        get_recent_search_repository,
        get_user_personal_repository,
        get_user_prefs_repository,
        get_weekly_bookmark_repository,
    )
    from app.modules.hoondok.models import (
        ClientErrorEvent,
        JeongseongPeriod,
        JeongseongReading,
        MissionLog,
        PassageHighlight,
        PassageMark,
        ReadingPosition,
    )
    from app.modules.hoondok.practice.repository import JeongseongRepository, MissionLogRepository
    from app.modules.hoondok.reading.library_repository import LibraryRepository
    from app.modules.identity.repository import UserRepository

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
                NotificationPreference.__table__,
                PushSubscription.__table__,
                ReadingPosition.__table__,
                PassageMark.__table__,
                PassageHighlight.__table__,
            ],
        )
    session = AsyncSession(engine, expire_on_commit=False)
    users = UserRepository(session)
    notifications = NotificationRepository(session)
    me = await users.create(User(email="purge@example.com", display_name="효진"))
    await notifications.save_subscription(PushSubscription(user_id=me.id, endpoint=ENDPOINT, p256dh="a", auth="b"))
    await notifications.save_preference(NotificationPreference(user_id=me.id, read_enabled=True))

    app.dependency_overrides[get_identity_repository] = lambda: users
    app.dependency_overrides[get_notification_repository] = lambda: notifications
    app.dependency_overrides[get_mission_repository] = lambda: MissionLogRepository(session)
    app.dependency_overrides[get_jeongseong_repository] = lambda: JeongseongRepository(session)
    app.dependency_overrides[get_library_repository] = lambda: LibraryRepository(session)
    app.dependency_overrides[get_card_repository] = lambda: _NoopPurger()  # 이 테스트는 알림 테이블만 본다
    app.dependency_overrides[get_public_question_repository] = lambda: _NoopPurger()
    app.dependency_overrides[get_ask_repository] = lambda: _NoopPurger()
    app.dependency_overrides[get_meditation_share_repository] = lambda: _NoopPurger()  # 훈독 나눔 purger (DEC-PWA-031)
    app.dependency_overrides[get_meditation_record_repository] = lambda: (
        _NoopPurger()
    )  # 네 단계 훈독 기록 purger (API-HD-094)
    app.dependency_overrides[get_jeongseong_closing_repository] = lambda: _NoopPurger()  # 정성 맺기 purger (API-HD-097)
    app.dependency_overrides[get_card_collection_repository] = lambda: _NoopPurger()  # 나만의 모음 purger (API-HD-100)
    app.dependency_overrides[get_note_repository] = lambda: _NoopPurger()  # 한 줄 기록 purger (API-HD-113)
    app.dependency_overrides[get_read_range_repository] = lambda: _NoopPurger()  # 읽음 표시 purger (API-HD-118)
    app.dependency_overrides[get_user_prefs_repository] = lambda: _NoopPurger()  # 화면 설정 purger (API-HD-120)
    app.dependency_overrides[get_recent_search_repository] = lambda: _NoopPurger()  # 최근 검색 purger (API-HD-122)
    app.dependency_overrides[get_user_personal_repository] = lambda: (
        _NoopPurger()
    )  # 맞춤 첫 말씀 답 purger (API-HD-126)
    app.dependency_overrides[get_weekly_bookmark_repository] = lambda: (
        _NoopPurger()
    )  # 이번 주 책갈피 purger (ENT-HD-039)
    try:
        client = TestClient(app)
        client.cookies.set(COOKIE_NAME, IdentityService.issue_token(me))
        assert client.delete("/hoondok/auth/me", headers=XHR).status_code == 204
    finally:
        for provider in (
            get_identity_repository,
            get_notification_repository,
            get_mission_repository,
            get_jeongseong_repository,
            get_library_repository,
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

    assert (await session.execute(select(PushSubscription))).scalars().all() == []
    assert (await session.execute(select(NotificationPreference))).scalars().all() == []
    await session.close()
    await engine.dispose()


class _NoopPurger:
    async def delete_for_user(self, _user_id) -> None:
        return None
