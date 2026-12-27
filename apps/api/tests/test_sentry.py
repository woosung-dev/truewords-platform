"""Sentry 설정 — DSN 이 비면 켜지 않고, 보내기 전 개인정보를 지운다."""

from unittest.mock import patch

from pydantic import SecretStr

from app.core import sentry
from app.core.config import settings


def test_init_skipped_without_dsn():
    for dsn in (None, SecretStr(""), SecretStr("   ")):
        with patch.object(sentry.sentry_sdk, "init") as init:
            assert sentry.init_sentry(settings.model_copy(update={"sentry_dsn": dsn})) is False
            init.assert_not_called()


def test_init_errors_only_without_pii():
    configured = settings.model_copy(
        update={"sentry_dsn": SecretStr("https://public@example.ingest.sentry.io/1"), "environment": "production"}
    )
    with patch.object(sentry.sentry_sdk, "init") as init:
        assert sentry.init_sentry(configured) is True
    options = init.call_args.kwargs
    assert options["environment"] == "production"
    assert options["send_default_pii"] is False
    assert options["traces_sample_rate"] == 0.0
    assert options["profiles_sample_rate"] == 0.0
    assert options["enable_logs"] is False
    assert options["include_local_variables"] is False
    assert options["max_request_body_size"] == "never"
    assert options["before_send"] is sentry.before_send


def test_before_send_removes_request_user_and_sensitive_values():
    event = {
        "request": {
            "method": "POST",
            "url": "https://api.example/hoondok/ask/stream?q=비밀",
            "query_string": "q=비밀",
            "headers": {"Authorization": "Bearer x", "Cookie": "hoondok_token=x"},
            "cookies": {"hoondok_token": "x"},
            "data": {"question": "개인 고민"},
            "env": {"REMOTE_ADDR": "1.2.3.4"},
        },
        "user": {"id": "u1", "email": "a@b.c", "username": "효진", "ip_address": "1.2.3.4"},
        "extra": {"question": "개인 고민", "request_id": "r1", "nested": {"Email": "a@b.c", "count": 2}},
        "contexts": {"ask": {"answer": "답", "note": "메모", "mode": "default"}},
        "breadcrumbs": {
            "values": [
                {"type": "log", "category": "app.chat", "message": "질문 원문"},
                {"category": "console", "message": "콘솔"},
                {
                    "type": "http",
                    "category": "httplib",
                    "data": {"url": "https://x.example/search?q=비밀", "http.query": "q=비밀", "method": "GET"},
                },
            ]
        },
    }
    result = sentry.before_send(event)
    assert result is not None
    assert result["request"] == {"method": "POST", "url": "https://api.example/hoondok/ask/stream"}
    assert "user" not in result
    assert result["extra"] == {
        "question": "[Filtered]",
        "request_id": "r1",
        "nested": {"Email": "[Filtered]", "count": 2},
    }
    assert result["contexts"] == {"ask": {"answer": "[Filtered]", "note": "[Filtered]", "mode": "default"}}
    crumbs = result["breadcrumbs"]["values"]
    assert crumbs == [
        {"type": "http", "category": "httplib", "data": {"url": "https://x.example/search", "method": "GET"}}
    ]
    assert "비밀" not in str(result) and "개인 고민" not in str(result) and "a@b.c" not in str(result)


def test_before_breadcrumb_drops_logging_and_console():
    assert sentry.before_breadcrumb({"type": "log", "category": "app.chat", "message": "질문"}) is None
    assert sentry.before_breadcrumb({"category": "console", "message": "x"}) is None
    kept = sentry.before_breadcrumb({"category": "navigation", "data": {"from": "/a", "to": "/b"}})
    assert kept == {"category": "navigation", "data": {"from": "/a", "to": "/b"}}


def test_unhandled_exception_is_captured_without_pii_and_handled_http_error_is_not():
    """실제 SDK 로 처리 안 된 예외 1건만 보내고, 그 이벤트에 쿠키·헤더·쿼리·본문이 없는지 본다."""
    import sentry_sdk
    from fastapi import FastAPI, HTTPException
    from fastapi.responses import JSONResponse
    from fastapi.testclient import TestClient
    from sentry_sdk.transport import Transport

    events: list[dict] = []

    class CaptureTransport(Transport):
        def capture_envelope(self, envelope):  # type: ignore[override]
            for item in envelope.items:
                payload = item.payload.json
                if item.type == "event" and payload is not None:
                    events.append(payload)

    configured = settings.model_copy(update={"sentry_dsn": SecretStr("https://public@example.ingest.sentry.io/1")})
    original_init = sentry_sdk.init
    with patch.object(
        sentry.sentry_sdk,
        "init",
        lambda **kw: original_init(transport=CaptureTransport, default_integrations=True, **kw),
    ):
        assert sentry.init_sentry(configured)
    try:
        app = FastAPI()

        @app.post("/boom")
        async def boom():
            raise RuntimeError("boom")

        @app.get("/handled")
        async def handled():
            raise HTTPException(status_code=503, detail="busy")

        async def catch_all(request, exc):  # main.py 의 unhandled_exception_handler 와 같은 모양
            return JSONResponse(status_code=500, content={"error_code": "INTERNAL_ERROR"})

        app.add_exception_handler(Exception, catch_all)
        client = TestClient(app, raise_server_exceptions=False)
        assert client.get("/handled").status_code == 503
        response = client.post(
            "/boom?q=비밀",
            json={"question": "개인 고민"},
            headers={"Authorization": "Bearer secret", "Cookie": "hoondok_token=secret"},
        )
        assert response.status_code == 500
        sentry_sdk.flush()
    finally:
        sentry_sdk.get_client().close()
        sentry_sdk.get_global_scope().set_client(None)

    assert len(events) == 1
    event = events[0]
    assert event["exception"]["values"][-1]["type"] == "RuntimeError"
    assert set(event.get("request", {})) <= {"method", "url"}
    assert "user" not in event
    dumped = str(event)
    for leaked in ("비밀", "개인 고민", "secret", "hoondok_token"):
        assert leaked not in dumped
