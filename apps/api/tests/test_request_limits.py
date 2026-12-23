"""공개 API 가 받는 본문의 상한과, 거절 응답·운영 문서 노출·오류 문구에 값이 새지 않는지."""

import asyncio
import os
import re
import subprocess
import sys
import uuid

import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from app.core.common.database import engine
from app.main import app
from app.modules.hoondok.collections.collections_schemas import CardCollectionsInput

XHR = {"X-Requested-With": "XMLHttpRequest"}
client = TestClient(app)


@pytest.mark.parametrize(
    ("path", "limit"),
    [
        ("/hoondok/auth/login", 256 * 1024),
        ("/hoondok/inquiries", 1_500_000),
        ("/admin/hoondok/ai-summaries/external/check", 1_500_000),
    ],
)
def test_oversized_json_is_refused_before_parsing(path: str, limit: int):
    """로그인·CSRF 검사 전에 본문 전체를 읽던 라우트가 상한에서 멈춘다. 상한 이하는 원래 검사까지 간다."""
    assert (
        client.post(path, content=b"x" * (limit + 1), headers={"Content-Type": "application/json"}).status_code == 413
    )
    under = client.post(path, content=b"x" * (limit - 1), headers={"Content-Type": "application/json"})
    assert under.status_code != 413


def test_largest_valid_inquiry_image_is_not_cut_by_the_limit():
    body = {"kind": "question", "message": "가" * 1000, "image": "A" * 1_400_000}
    assert (
        client.post("/hoondok/inquiries", json=body, headers=XHR).status_code == 422
    )  # 413 이 아니라 사진 검사에서 거절


def test_validation_error_does_not_echo_input():
    """422 가 받은 값을 그대로 돌려주면 큰 본문을 다시 직렬화하느라 워커가 멈춘다."""
    secret = "비밀번호-원문"
    res = client.post("/hoondok/auth/login", json={"email": "a@example.com", "password": [secret] * 1000}, headers=XHR)
    assert res.status_code == 422
    assert secret not in res.text
    assert set(res.json()["detail"][0]) == {"type", "loc", "msg"}


def test_long_collection_list_stops_at_the_limit():
    """상한이 없으면 잘못된 값 수만 개마다 오류를 만드느라 워커가 몇 초씩 멈춘다."""
    with pytest.raises(ValidationError) as exc:
        CardCollectionsInput.model_validate({"collection_ids": ["x"] * 50_000})
    assert exc.value.error_count() <= 102


@pytest.mark.parametrize(("environment", "status"), [("production", 404), ("development", 200)])
def test_api_docs_are_closed_only_in_production(environment: str, status: int):
    env = {**os.environ, "ENVIRONMENT": environment, "COOKIE_SECURE": "true", "ADMIN_JWT_SECRET": "t" * 40}
    env |= {"WEB_FRONTEND_URL": "https://web.example", "ADMIN_FRONTEND_URL": "https://admin.example"}
    code = (
        "from fastapi.testclient import TestClient; from app.main import app; client = TestClient(app); "
        "print(*[client.get(path).status_code for path in ('/docs', '/redoc', '/openapi.json')])"
    )
    out = subprocess.run(
        [sys.executable, "-W", "ignore", "-c", code], env=env, capture_output=True, text=True, timeout=60
    )
    assert out.stdout.split() == [str(status)] * 3, out.stderr[-500:]


def test_database_errors_hide_bound_values():
    """실패한 문장의 바인드 값(기도·기록 원문)이 예외 문구에 실리면 로그와 Sentry 에 남는다."""
    assert engine.sync_engine.hide_parameters is True


def test_admin_logout_requires_csrf_header():
    """운영 관리자 쿠키는 SameSite=None 이라, 다른 사이트의 폼이 관리자를 로그아웃시키지 못하게 헤더를 요구한다."""
    assert client.post("/admin/auth/logout").status_code == 403
    assert client.post("/admin/auth/logout", headers=XHR).status_code == 401


def test_uploads_check_login_before_reading_the_body():
    """로그인하지 않은 업로드는 본문을 한 조각도 읽지 않고 401 로 끝난다. 새 업로드 라우트도 여기에 걸린다."""
    uploads = [
        (method.upper(), re.sub(r"\{[^}]+\}", str(uuid.uuid4()), path.replace("{kind}", "image")))
        for path, item in app.openapi()["paths"].items()
        for method, operation in item.items()
        if "multipart/form-data" in operation.get("requestBody", {}).get("content", {})
    ]
    assert len(uploads) == 7
    for method, path in uploads:
        read: list[int] = []

        def body(read: list[int] = read):
            for _ in range(4):
                read.append(1)
                yield b"x" * 1024

        assert (send_raw(method, path, body()), read) == (401, []), path


def send_raw(method: str, path: str, chunks) -> int:
    """TestClient 는 본문을 미리 다 읽어 보내므로, 앱을 직접 불러 receive 가 불린 만큼만 본문을 만든다."""
    status = 0

    async def receive():
        chunk = next(chunks, None)
        return {"type": "http.request", "body": chunk or b"", "more_body": chunk is not None}

    async def send(message):
        nonlocal status
        if message["type"] == "http.response.start":
            status = message["status"]

    headers = [(b"content-type", b"multipart/form-data; boundary=x"), (b"x-requested-with", b"XMLHttpRequest")]
    scope = {
        "type": "http",
        "asgi": {"version": "3.0"},
        "http_version": "1.1",
        "method": method,
        "scheme": "http",
        "path": path,
        "raw_path": path.encode(),
        "query_string": b"",
        "root_path": "",
        "headers": headers,
        "client": ("127.0.0.1", 1),
        "server": ("test", 80),
    }
    asyncio.run(app(scope, receive, send))
    return status
