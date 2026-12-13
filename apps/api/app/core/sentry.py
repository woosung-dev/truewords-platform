"""Sentry 오류 추적 — 처리 안 된 예외(500)만 보낸다.

- DSN(SENTRY_DSN)이 비어 있으면 init 하지 않는다. 로컬·CI·테스트는 늘 꺼져 있다.
- 오류만: 성능 추적·프로파일링·로그 수집을 켜지 않는다.
- 개인정보: 요청 쿠키·헤더·쿼리·본문, 사용자 정보, 질문·노트 같은 키 값, 지역 변수를 보내지 않는다.
  질문 본문을 로그에 남기지 않는 기존 규칙과 같이 logging breadcrumb 도 보내지 않는다.
"""

import logging
import os
from typing import Any
from urllib.parse import urlsplit, urlunsplit

import sentry_sdk
from sentry_sdk.integrations.fastapi import FastApiIntegration
from sentry_sdk.integrations.logging import LoggingIntegration
from sentry_sdk.integrations.starlette import StarletteIntegration

from app.core.config import Settings

FILTERED = "[Filtered]"
# extra·contexts·breadcrumb data 안에서 값을 지우는 키(소문자 비교). 사용자 입력·식별 정보가 담길 수 있는 이름이다.
SENSITIVE_KEYS = frozenset(
    {
        "question",
        "content",
        "note",
        "body",
        "text",
        "answer",
        "email",
        "name",
        "display_name",
        "phone",
        "query",
        "q",
        "password",
        "token",
        "cookie",
        "cookies",
        "authorization",
    }
)
# 요청에서 남기는 칸. 나머지(cookies·headers·query_string·data·env)는 지운다.
REQUEST_KEEP = ("method", "url")
# 사용자 입력이 섞일 수 있는 breadcrumb 은 통째로 버린다.
DROPPED_BREADCRUMB_TYPES = frozenset({"log"})
DROPPED_BREADCRUMB_CATEGORIES = frozenset({"console", "logging"})
HTTP_BREADCRUMB_CATEGORIES = frozenset({"httplib", "http", "fetch", "xhr"})


def _strip_query(url: Any) -> Any:
    if not isinstance(url, str):
        return url
    parts = urlsplit(url)
    return urlunsplit((parts.scheme, parts.netloc, parts.path, "", ""))


def _scrub(value: Any) -> Any:
    """dict·list 를 따라 내려가며 민감 키의 값을 지운다."""
    if isinstance(value, dict):
        return {
            key: FILTERED if isinstance(key, str) and key.lower() in SENSITIVE_KEYS else _scrub(item)
            for key, item in value.items()
        }
    if isinstance(value, list):
        return [_scrub(item) for item in value]
    return value


def _scrub_breadcrumb(crumb: dict[str, Any]) -> dict[str, Any] | None:
    if crumb.get("type") in DROPPED_BREADCRUMB_TYPES or crumb.get("category") in DROPPED_BREADCRUMB_CATEGORIES:
        return None
    data = crumb.get("data")
    if isinstance(data, dict):
        data = _scrub(data)
        if crumb.get("category") in HTTP_BREADCRUMB_CATEGORIES or crumb.get("type") == "http":
            data.pop("http.query", None)
            data.pop("http.fragment", None)
            for key in ("request_body", "response_body", "body"):
                data.pop(key, None)
            if "url" in data:
                data["url"] = _strip_query(data["url"])
        crumb["data"] = data
    return crumb


def before_send(event: dict[str, Any], hint: dict[str, Any] | None = None) -> dict[str, Any] | None:
    """보내기 직전 개인정보를 지운다. 요청은 method·url(쿼리 제외)만, 사용자 정보는 통째로 뺀다."""
    request = event.get("request")
    if isinstance(request, dict):
        kept = {key: request[key] for key in REQUEST_KEEP if key in request}
        if "url" in kept:
            kept["url"] = _strip_query(kept["url"])
        event["request"] = kept
    event.pop("user", None)
    for key in ("extra", "contexts", "tags"):
        if isinstance(event.get(key), dict):
            event[key] = _scrub(event[key])
    breadcrumbs = event.get("breadcrumbs")
    values = breadcrumbs.get("values") if isinstance(breadcrumbs, dict) else breadcrumbs
    if isinstance(values, list):
        cleaned = [c for c in (_scrub_breadcrumb(dict(crumb)) for crumb in values if isinstance(crumb, dict)) if c]
        if isinstance(breadcrumbs, dict):
            breadcrumbs["values"] = cleaned
        else:
            event["breadcrumbs"] = cleaned
    return event


def before_breadcrumb(crumb: dict[str, Any], hint: dict[str, Any] | None = None) -> dict[str, Any] | None:
    return _scrub_breadcrumb(crumb)


def init_sentry(settings: Settings) -> bool:
    """DSN 이 있을 때만 켠다. 켰으면 True."""
    dsn = settings.sentry_dsn.get_secret_value().strip() if settings.sentry_dsn else ""
    if not dsn:
        return False
    sentry_sdk.init(
        dsn=dsn,
        environment=settings.environment,
        # 운영 compose 의 .env 에 있는 backend 이미지 태그(커밋 sha). 없으면 비운다.
        release=os.environ.get("BACKEND_TAG") or None,
        send_default_pii=False,
        include_local_variables=False,
        max_request_body_size="never",
        traces_sample_rate=0.0,
        profiles_sample_rate=0.0,
        enable_logs=False,
        before_send=before_send,  # type: ignore[arg-type]
        before_breadcrumb=before_breadcrumb,  # type: ignore[arg-type]
        integrations=[
            # 처리한 HTTPException(4xx·5xx 응답)은 보내지 않는다. 처리 안 된 예외는 ASGI 미들웨어가 잡는다.
            StarletteIntegration(failed_request_status_codes=set()),
            FastApiIntegration(failed_request_status_codes=set()),
            # ERROR 이상 로그만 이벤트로, 그보다 낮은 로그는 breadcrumb·Sentry 로그로 보내지 않는다(level=None).
            LoggingIntegration(level=None, event_level=logging.ERROR, sentry_logs_level=None),
        ],
    )
    return True
