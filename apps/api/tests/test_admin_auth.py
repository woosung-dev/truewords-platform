"""관리자 인증 유틸리티 + Cookie/CSRF 테스트."""

import time
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import jwt
import pytest
from route_helpers import dependency_callables, iter_api_routes

from app.core.config import settings
from app.modules.admin.auth import (
    create_access_token,
    decode_access_token,
    hash_password,
    verify_password,
)
from app.modules.admin.dependencies import (
    COOKIE_NAME,
    AdminPrincipal,
    demo_admin_email,
    get_current_admin,
    require_admin_gate,
    verify_csrf,
)

# --- 기존 유틸리티 테스트 ---


def test_hash_password_creates_bcrypt_hash():
    hashed = hash_password("test1234")
    assert hashed != "test1234"
    assert hashed.startswith("$2b$")


def test_verify_password_correct():
    hashed = hash_password("mypassword")
    assert verify_password("mypassword", hashed) is True


def test_verify_password_wrong():
    hashed = hash_password("mypassword")
    assert verify_password("wrongpassword", hashed) is False


def test_create_and_decode_access_token():
    data = {"sub": "user-123", "role": "admin", "email": "admin@test.com"}
    token = create_access_token(data)
    decoded = decode_access_token(token)

    assert decoded is not None
    assert decoded["sub"] == "user-123"
    assert decoded["role"] == "admin"
    assert decoded["email"] == "admin@test.com"
    assert "exp" in decoded


def test_decode_invalid_token_returns_none():
    result = decode_access_token("invalid.jwt.token")
    assert result is None


def test_decode_empty_token_returns_none():
    result = decode_access_token("")
    assert result is None


def _signed(claims: dict, *, key: str | None = None, alg: str = "HS256") -> str:
    return jwt.encode(claims, settings.admin_jwt_secret.get_secret_value() if key is None else key, algorithm=alg)


def test_forged_or_expired_tokens_are_rejected():
    claims = {"sub": str(uuid.uuid4()), "role": "admin", "exp": int(time.time()) + 600}
    good = _signed(claims)
    assert decode_access_token(good) == claims

    header, payload, signature = good.split(".")
    other_payload = _signed({**claims, "role": "superadmin"}).split(".")[1]
    bad = {
        "만료": _signed({**claims, "exp": int(time.time()) - 1}),
        "다른 키": _signed(claims, key="attacker-secret-key-0123456789abcdef"),
        "같은 키 다른 알고리즘": _signed(claims, alg="HS512"),
        "alg none": _signed(claims, key="", alg="none"),
        "내용 바꿔치기": f"{header}.{other_payload}.{signature}",
        "서명 제거": f"{header}.{payload}.",
        "훈독 aud": _signed({**claims, "aud": "hoondok"}),
    }
    assert {name: decode_access_token(token) for name, token in bad.items()} == dict.fromkeys(bad)


# --- Cookie 기반 인증 테스트 ---


def _make_request(cookies=None, method="GET", headers=None):
    """테스트용 Request mock."""
    request = MagicMock()
    request.cookies = cookies or {}
    request.method = method
    request.headers = headers or {}
    return request


@pytest.mark.asyncio
async def test_get_current_admin_from_cookie():
    user_id = str(uuid.uuid4())
    token = create_access_token({"sub": user_id, "role": "admin", "email": "admin@test.com"})
    request = _make_request(cookies={COOKIE_NAME: token})

    result = await get_current_admin(request)

    assert result["user_id"] == uuid.UUID(user_id)
    assert result["role"] == "admin"
    assert result["email"] == "admin@test.com"


@pytest.mark.asyncio
async def test_get_current_admin_old_token_without_email_claim():
    """email claim 없는 구 토큰 → email None (하위 호환 잠금)."""
    token = create_access_token({"sub": str(uuid.uuid4()), "role": "admin"})
    request = _make_request(cookies={COOKIE_NAME: token})

    result = await get_current_admin(request)

    assert result["email"] is None


@pytest.mark.asyncio
async def test_get_current_admin_no_cookie_returns_401():
    from fastapi import HTTPException

    request = _make_request(cookies={})
    with pytest.raises(HTTPException) as exc_info:
        await get_current_admin(request)
    assert exc_info.value.status_code == 401


@pytest.mark.asyncio
async def test_get_current_admin_invalid_token_returns_401():
    from fastapi import HTTPException

    request = _make_request(cookies={COOKIE_NAME: "invalid.jwt.token"})
    with pytest.raises(HTTPException) as exc_info:
        await get_current_admin(request)
    assert exc_info.value.status_code == 401


# --- CSRF 검증 테스트 ---


@pytest.mark.asyncio
async def test_verify_csrf_get_request_passes():
    """GET 요청은 CSRF 검증 불필요."""
    request = _make_request(method="GET")
    await verify_csrf(request)


@pytest.mark.asyncio
async def test_verify_csrf_post_with_header_passes():
    """POST + X-Requested-With 헤더 있으면 통과."""
    request = _make_request(
        method="POST",
        headers={"X-Requested-With": "XMLHttpRequest"},
    )
    await verify_csrf(request)


@pytest.mark.asyncio
async def test_verify_csrf_post_without_header_fails():
    """POST + X-Requested-With 헤더 없으면 403."""
    from fastapi import HTTPException

    request = _make_request(method="POST", headers={})
    with pytest.raises(HTTPException) as exc_info:
        await verify_csrf(request)
    assert exc_info.value.status_code == 403


@pytest.mark.asyncio
async def test_verify_csrf_put_without_header_fails():
    """PUT + X-Requested-With 헤더 없으면 403."""
    from fastapi import HTTPException

    request = _make_request(method="PUT", headers={})
    with pytest.raises(HTTPException) as exc_info:
        await verify_csrf(request)
    assert exc_info.value.status_code == 403


@pytest.mark.asyncio
async def test_verify_csrf_delete_with_header_passes():
    """DELETE + X-Requested-With 헤더 있으면 통과."""
    request = _make_request(
        method="DELETE",
        headers={"X-Requested-With": "XMLHttpRequest"},
    )
    await verify_csrf(request)


@pytest.mark.asyncio
async def test_verify_csrf_patch_without_header_fails():
    """audit 2차 C-2 (2026-05-15): PATCH 요청도 CSRF 검증 대상.

    기존 verify_csrf 는 POST/PUT/DELETE 만 검사해서 data_router 의
    /display-name PATCH 가 무방비. 본 회귀 잠금.
    """
    from fastapi import HTTPException

    request = _make_request(method="PATCH", headers={})
    with pytest.raises(HTTPException) as exc_info:
        await verify_csrf(request)
    assert exc_info.value.status_code == 403


@pytest.mark.asyncio
async def test_verify_csrf_patch_with_header_passes():
    """PATCH + X-Requested-With 헤더 있으면 통과."""
    request = _make_request(
        method="PATCH",
        headers={"X-Requested-With": "XMLHttpRequest"},
    )
    await verify_csrf(request)


# --- 시연 한시 관리자 게이트 테스트 (ponytail: 시연 종료 후 게이트와 함께 삭제) ---


@pytest.mark.asyncio
async def test_require_admin_gate_passes_for_demo_admin_case_insensitive():
    """게이트 이메일(conftest 가 env 로 고정)은 대소문자 무관 통과."""
    current: AdminPrincipal = {"user_id": uuid.uuid4(), "role": "admin", "email": "Demo-Admin@Example.com"}
    result = await require_admin_gate(current)
    assert result is current


@pytest.mark.asyncio
async def test_require_admin_gate_rejects_other_email_403():
    from fastapi import HTTPException

    current: AdminPrincipal = {"user_id": uuid.uuid4(), "role": "admin", "email": "admin@test.com"}
    with pytest.raises(HTTPException) as exc_info:
        await require_admin_gate(current)
    assert exc_info.value.status_code == 403


@pytest.mark.asyncio
async def test_require_admin_gate_rejects_missing_email_403():
    """email claim 없는 구 토큰(None)도 403 — 재로그인 유도."""
    from fastapi import HTTPException

    current: AdminPrincipal = {"user_id": uuid.uuid4(), "role": "admin", "email": None}
    with pytest.raises(HTTPException) as exc_info:
        await require_admin_gate(current)
    assert exc_info.value.status_code == 403


def test_admin_gate_route_wiring():
    """게이트 과차단/미차단 동시 방지 잠금 (전역 불변식).

    - /admin/* 모든 route 는 auth 3종(login/logout/me — 채팅 AuthGuard 가 me 사용)
      제외하고 require_admin_gate 필수. allowlist 방식이 아니라 전수 검사라서
      admin/router.py 에 게이트 없는 신규 route 가 추가되면 즉시 실패한다.
    - /admin 밖 공개 경로(chatbots/원문보기 chunks/health 등)는 게이트 금지.
    - 예외: LLM 답 생성 /chat·/chat/stream 은 게이트 필수(익명 비용 상한 우회 차단, 보안 점검).
    """
    with patch("app.main.init_db", new_callable=AsyncMock):
        from app.main import app

    AUTH_OPEN = {"/admin/auth/login", "/admin/auth/logout", "/admin/auth/me"}
    GATED_ANSWER = {"/chat", "/chat/stream"}

    gated_count = 0
    for route, inherited in iter_api_routes(app):
        methods = getattr(route, "methods", None)
        path = getattr(route, "path", None)
        if not methods or path is None:
            continue
        has_gate = require_admin_gate in dependency_callables(route, inherited)
        if path.startswith("/admin/"):
            if path in AUTH_OPEN:
                assert not has_gate, f"{path} 인증 라우트가 게이트에 과차단됨"
            else:
                gated_count += 1
                assert has_gate, f"{path} 에 require_admin_gate 누락"
        elif path in GATED_ANSWER:
            assert has_gate, f"{path} 에 require_admin_gate 누락"
        else:
            assert not has_gate, f"공개 경로 {path} 가 게이트에 차단됨"

    # 게이트 대상 라우터 5종이 실제로 순회됐는지 sanity check (2026-07 기준 34 routes)
    assert gated_count >= 20, f"게이트 대상 route 가 {gated_count}개뿐 — app 구성 확인 필요"


@pytest.mark.asyncio
async def test_login_token_includes_email_claim():
    """login 발급 JWT 에 email claim 포함 — 게이트·프론트 분기의 계약 잠금."""
    from app.modules.admin.schemas import AdminLoginRequest
    from app.modules.admin.service import AdminService

    user = MagicMock()
    user.id = uuid.uuid4()
    user.role = "admin"
    user.email = "admin@test.com"
    user.is_active = True
    user.hashed_password = hash_password("pw12345")

    repo = MagicMock()
    repo.get_user_by_email = AsyncMock(return_value=user)
    repo.commit = AsyncMock()

    result = await AdminService(repo).login(AdminLoginRequest(email="admin@test.com", password="pw12345"))
    decoded = decode_access_token(result.access_token)

    assert decoded is not None
    assert decoded["email"] == "admin@test.com"


@pytest.mark.asyncio
async def test_me_endpoint_returns_email():
    """/admin/auth/me 응답 body 에 email 포함 — 프론트 AuthGuard 계약 잠금."""
    from httpx import ASGITransport, AsyncClient

    with patch("app.main.init_db", new_callable=AsyncMock):
        from app.main import app

    app.dependency_overrides[get_current_admin] = lambda: {
        "user_id": uuid.uuid4(),
        "role": "admin",
        "email": "admin@test.com",
    }
    try:
        transport = ASGITransport(app=app)
        async with AsyncClient(transport=transport, base_url="http://test") as client:
            res = await client.get("/admin/auth/me")
    finally:
        app.dependency_overrides.pop(get_current_admin, None)

    assert res.status_code == 200
    assert res.json()["email"] == "admin@test.com"


def test_demo_admin_email_is_normalized_from_env(monkeypatch):
    """게이트 비교는 소문자·공백 정규화 — env 값의 대소문자·여백과 무관해야 한다."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "demo_admin_email", "  Demo-Admin@Example.com ")
    assert demo_admin_email() == "demo-admin@example.com"


@pytest.mark.asyncio
async def test_require_admin_gate_denies_everyone_when_unset(monkeypatch):
    """DEMO_ADMIN_EMAIL 미설정이면 아무도 통과하지 못한다 — 빈 게이트와 빈 이메일이 '일치' 로 새지 않는다."""
    from fastapi import HTTPException

    from app.core.config import settings

    monkeypatch.setattr(settings, "demo_admin_email", "")
    for email in ("", None, "demo-admin@example.com"):
        current: AdminPrincipal = {"user_id": uuid.uuid4(), "role": "admin", "email": email}
        with pytest.raises(HTTPException) as exc_info:
            await require_admin_gate(current)
        assert exc_info.value.status_code == 403, email


def test_data_router_applies_verify_csrf_at_router_level():
    """data_router 의 destructive endpoint 8건이 router-level verify_csrf 의존.

    audit 2차 C-2 잠금 — APIRouter dependencies 에서 verify_csrf 가 빠지면 본 test 실패.
    """
    from app.modules.admin.data_router import router as data_router

    dep_callables = [getattr(d, "dependency", None) for d in data_router.dependencies]
    assert verify_csrf in dep_callables, (
        "data_router APIRouter dependencies 에 verify_csrf 누락 — destructive POST/"
        "PUT/PATCH/DELETE 8 routes 가 CSRF 무방비"
    )


@pytest.mark.asyncio
async def test_login_unknown_email_still_runs_bcrypt():
    """보안 점검 login-bcrypt-short-circuit-timing-enumeration 회귀 —
    없는 이메일도 bcrypt 비교를 한 번 돌려 응답 시간으로 관리자 이메일이 드러나지 않는다."""
    from fastapi import HTTPException

    from app.modules.admin import auth as auth_module
    from app.modules.admin.schemas import AdminLoginRequest
    from app.modules.admin.service import AdminService

    repo = MagicMock()
    repo.get_user_by_email = AsyncMock(return_value=None)
    repo.commit = AsyncMock()
    with patch.object(auth_module, "verify_password", wraps=auth_module.verify_password) as spy:
        with pytest.raises(HTTPException) as exc:
            await AdminService(repo).login(AdminLoginRequest(email="nobody@test.com", password="pw12345"))
    assert exc.value.status_code == 401
    assert spy.call_count == 1
    repo.commit.assert_awaited_once()  # bcrypt 를 기다리는 동안 커넥션을 쥐지 않는다
