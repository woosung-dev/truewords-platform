"""audit 2차 C-3 (2026-05-15): X-Forwarded-For 파싱 helper 회귀 잠금.

Cloud Run / Vercel 등 reverse proxy 환경에서 모든 요청이 LB IP 로 집계되어
IP-기반 rate limiter 가 무력화되던 결함 fix. `extract_client_ip` 가 XFF 첫 토큰
우선 사용. 기존 `request.client.host` 만 의존 시 회귀.
"""

from __future__ import annotations

from unittest.mock import Mock

from starlette.datastructures import Headers

from app.modules.safety.middleware import extract_client_ip


def _make_request(headers: dict[str, str] | None = None, client_host: str | None = None) -> Mock:
    request = Mock()
    request.headers = Headers(headers or {})
    request.client = Mock(host=client_host) if client_host else None
    return request


def test_xff_first_token_when_header_present():
    """XFF 헤더가 있으면 첫 번째 토큰 (원 클라이언트) 사용."""
    request = _make_request(
        headers={"x-forwarded-for": "203.0.113.5, 10.0.0.1, 192.168.0.1"},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "203.0.113.5"


def test_xff_single_value_when_no_chain():
    """XFF 가 단일 값일 때 그대로 사용."""
    request = _make_request(
        headers={"x-forwarded-for": "198.51.100.42"},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "198.51.100.42"


def test_xff_strips_whitespace():
    """XFF 앞뒤 공백 정규화."""
    request = _make_request(
        headers={"x-forwarded-for": "  203.0.113.5  ,10.0.0.1"},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "203.0.113.5"


def test_fallback_to_socket_peer_when_xff_absent():
    """XFF 헤더 없으면 socket peer (request.client.host) fallback."""
    request = _make_request(headers={}, client_host="10.0.0.1")
    assert extract_client_ip(request) == "10.0.0.1"


def test_fallback_when_xff_empty_string():
    """XFF 가 빈 문자열이면 socket peer fallback."""
    request = _make_request(
        headers={"x-forwarded-for": ""},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "10.0.0.1"


def test_fallback_when_xff_first_token_is_whitespace():
    """XFF 첫 토큰이 공백만이면 socket peer fallback."""
    request = _make_request(
        headers={"x-forwarded-for": "  , 10.0.0.1"},
        client_host="172.16.0.1",
    )
    assert extract_client_ip(request) == "172.16.0.1"


def test_unknown_when_no_xff_no_socket():
    """XFF 없고 socket peer 도 없으면 'unknown'."""
    request = _make_request(headers={}, client_host=None)
    assert extract_client_ip(request) == "unknown"


# --- 진입 경로가 둘(Cloudflare Tunnel, 협회 도메인 edge-caddy)일 때의 위조 차단 -------
# Cloudflare 는 받은 XFF 뒤에 실제 IP 를 덧붙이고, edge-caddy 는 XFF 를 새로 쓰지만 CF-Connecting-IP 는
# 받은 그대로 넘긴다. 그래서 XFF 의 오른쪽 끝 공인 IP 만 믿는다.


def test_forged_cf_connecting_ip_is_ignored_behind_edge_caddy():
    """edge-caddy 경로 — 공격자가 요청마다 CF-Connecting-IP 를 바꿔도 같은 IP 로 센다."""
    keys = {
        extract_client_ip(
            _make_request(
                headers={"cf-connecting-ip": forged, "x-forwarded-for": "8.8.4.4"},
                client_host="172.18.0.5",
            )
        )
        for forged in ("1.2.3.4", "5.6.7.8")
    }
    assert keys == {"8.8.4.4"}


def test_forged_xff_prefix_is_ignored_behind_cloudflare():
    """Cloudflare 경로 — 앞에 심은 값이 아니라 Cloudflare 가 덧붙인 마지막 공인 IP 를 쓴다."""
    request = _make_request(
        headers={
            "cf-connecting-ip": "8.8.8.8",
            "x-forwarded-for": "1.2.3.4, 9.9.9.9, 8.8.8.8, 172.18.0.7",
        },
        client_host="172.18.0.5",
    )
    assert extract_client_ip(request) == "8.8.8.8"


def test_forged_first_xff_line_is_ignored():
    """헤더가 여러 줄로 오면 이어 붙여 본다 — 첫 줄만 읽으면 클라이언트가 심은 줄이 횟수 키가 된다."""
    request = _make_request(client_host="172.18.0.5")
    request.headers = Headers(raw=[(b"x-forwarded-for", b"1.2.3.4"), (b"x-forwarded-for", b"8.8.8.8")])
    assert extract_client_ip(request) == "8.8.8.8"


def test_ipv6_client_ip_from_xff():
    request = _make_request(
        headers={"x-forwarded-for": "junk, 2606:4700:4700::1111"},
        client_host="172.18.0.5",
    )
    assert extract_client_ip(request) == "2606:4700:4700::1111"


def test_falls_back_to_xff_when_cf_header_absent():
    """Cloudflare 를 거치지 않는 내부 호출은 기존 XFF 동작 유지 (회귀 잠금)."""
    request = _make_request(
        headers={"x-forwarded-for": "198.51.100.9, 10.0.0.1"},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "198.51.100.9"


def test_falls_back_to_xff_when_cf_header_blank():
    """CF-Connecting-IP 가 공백뿐이면 XFF 로 fallback."""
    request = _make_request(
        headers={"cf-connecting-ip": "   ", "x-forwarded-for": "198.51.100.10"},
        client_host="10.0.0.1",
    )
    assert extract_client_ip(request) == "198.51.100.10"


def test_falls_back_to_socket_peer_when_only_cf_blank():
    """CF-Connecting-IP 가 공백이고 XFF 도 없으면 socket peer."""
    request = _make_request(headers={"cf-connecting-ip": ""}, client_host="10.0.0.1")
    assert extract_client_ip(request) == "10.0.0.1"


def test_check_rate_limit_uses_xff(monkeypatch):
    """check_rate_limit dependency 가 extract_client_ip 결과를 limiter 키로 사용."""
    from app.modules.safety import middleware as middleware_mod

    captured: dict[str, str] = {}

    class FakeLimiter:
        def check(self, ip: str) -> None:
            captured["ip"] = ip

    monkeypatch.setattr(middleware_mod, "get_rate_limiter", lambda: FakeLimiter())

    request = _make_request(
        headers={"x-forwarded-for": "203.0.113.99, 10.0.0.1"},
        client_host="10.0.0.1",
    )
    import asyncio

    # pytest-asyncio 1.4 는 async 테스트 뒤 현재 이벤트 루프를 비우므로 get_event_loop() 가 RuntimeError.
    asyncio.run(middleware_mod.check_rate_limit(request))
    assert captured["ip"] == "203.0.113.99"
