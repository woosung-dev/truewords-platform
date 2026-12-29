"""훈독 카카오 로그인 — start → callback 전체 경로와 제공자 설정. 네트워크는 호출하지 않는다.

구글과 다른 점만 본다: 이메일 인증 여부를 userinfo 로 확인하고, 계정 키에 카카오 앱 ID 가 들어가며,
이메일이 다른 카카오 계정은 구글 계정과 합치지 않고 새 계정이 된다.
"""

from __future__ import annotations

from typing import Any
from urllib.parse import parse_qs, urlsplit

import httpx
import pytest
import test_identity_oauth
from oidc_support import KEY, make_claims, sign_rs256
from pydantic import SecretStr
from test_identity_oauth import XHR, Env, outcome, session_cookie_issued

from app.core.config import Settings
from app.main import app
from app.modules.identity.dependencies import get_login_providers
from app.modules.identity.oidc import KAKAO_ISSUER, build_login_providers

APP_ID = "1716143"
CLIENT = "kakao-rest-key"

env = test_identity_oauth.env  # 구글 흐름 테스트의 픽스처(sqlite 파일 DB + 앱)를 그대로 쓴다


def _settings(**overrides) -> Settings:
    values = {
        "_env_file": None,
        "gemini_api_key": SecretStr("k"),
        "hoondok_google_client_id": None,
        "hoondok_google_client_secret": None,
        "hoondok_kakao_client_id": f" {CLIENT} ",
        "hoondok_kakao_client_secret": SecretStr(" kakao-secret "),
        **overrides,
    }
    return Settings(**values)


class FakeKakao:
    """토큰·JWKS·userinfo 엔드포인트. userinfo 는 테스트가 바꿔 끼운다."""

    def __init__(self) -> None:
        self.nonce = ""
        self.sub = "4242"
        self.token: dict[str, list[str]] = {}
        self.access_token: str | None = "at-1"
        self.userinfo_status = 200
        self.userinfo: Any = {"sub": "4242", "email": "Me@Naver.com", "email_verified": True}
        self.userinfo_auth: list[str] = []

    def handler(self, request: httpx.Request) -> httpx.Response:
        url = f"{request.url.host}{request.url.path}"
        if url == "kauth.kakao.com/oauth/token":
            self.token = parse_qs(request.content.decode())
            claims = {"iss": KAKAO_ISSUER, "aud": CLIENT, "sub": self.sub, "nickname": " 효진 ", "nonce": self.nonce}
            now = make_claims()
            id_token = sign_rs256({**claims, "iat": now["iat"], "exp": now["exp"]})
            return httpx.Response(200, json={"id_token": id_token, "access_token": self.access_token})
        if url == "kauth.kakao.com/.well-known/jwks.json":
            return httpx.Response(200, json={"keys": [KEY.jwk]})
        if url == "kapi.kakao.com/v1/oidc/userinfo":
            self.userinfo_auth.append(request.headers["authorization"])
            return httpx.Response(self.userinfo_status, json=self.userinfo)
        raise AssertionError(f"예상 밖 네트워크 호출: {request.url}")


@pytest.fixture
def kakao(env: Env):
    fake = FakeKakao()
    providers = build_login_providers(_settings(), transport=httpx.MockTransport(fake.handler))
    app.dependency_overrides[get_login_providers] = lambda: providers
    return fake


def _login(env: Env, kakao: FakeKakao):
    res = env.client.post("/hoondok/auth/oauth/kakao/start", json={"intent": "login"}, headers=XHR)
    assert res.status_code == 200, res.text
    query = {k: v[0] for k, v in parse_qs(urlsplit(res.json()["authorization_url"]).query).items()}
    kakao.nonce = query["nonce"]
    callback = env.client.get(
        "/hoondok/auth/oauth/kakao/callback",
        params={"code": "c", "state": query["state"]},
        follow_redirects=False,
    )
    return query, callback


def test_first_login_creates_account_and_second_login_reuses_it(env: Env, kakao: FakeKakao):
    query, res = _login(env, kakao)
    assert outcome(res) == "created" and session_cookie_issued(res)
    assert query["client_id"] == CLIENT and query["prompt"] == "select_account"
    assert query["code_challenge_method"] == "S256"
    assert query["redirect_uri"].endswith("/api/backend/hoondok/auth/oauth/kakao/callback")
    assert "scope" not in query  # 동의항목은 콘솔 설정을 따른다
    assert kakao.token["client_secret"] == ["kakao-secret"] and "code_verifier" in kakao.token
    assert kakao.userinfo_auth == ["Bearer at-1"]
    [user], [identity] = env.users(), env.identities()
    assert (user.email, user.display_name, user.password_hash) == ("me@naver.com", "효진", None)
    assert user.email_verified_at is None  # 카카오는 이메일 소유를 보증하는 제공자가 아니다
    assert (identity.provider, identity.issuer, identity.subject_scope, identity.subject) == (
        "kakao",
        KAKAO_ISSUER,
        APP_ID,
        "4242",
    )
    env.cookies()
    assert outcome(_login(env, kakao)[1]) == "signed_in"
    assert env.counts() == (1, 1)


def test_different_email_from_google_account_becomes_a_separate_account(env: Env, kakao: FakeKakao):
    env.add_identity(env.add_user("me@gmail.com", password=None))
    assert outcome(_login(env, kakao)[1]) == "created"
    assert env.counts() == (2, 2)


def test_same_email_as_existing_account_is_not_merged(env: Env, kakao: FakeKakao):
    env.add_identity(env.add_user("me@naver.com", password=None))
    res = _login(env, kakao)[1]
    assert outcome(res) == "error=email_exists" and not session_cookie_issued(res)
    assert env.counts() == (1, 1)


@pytest.mark.parametrize(
    "userinfo",
    [{"sub": "4242"}, {"sub": "4242", "email": "a@b.c", "email_verified": False}, {"sub": "4242", "email": "a@b.c"}],
    ids=["no-email", "unverified", "flag-missing"],
)
def test_missing_or_unverified_email_is_rejected(env: Env, kakao: FakeKakao, userinfo: dict):
    kakao.userinfo = userinfo
    assert outcome(_login(env, kakao)[1]) == "error=email_unverified"
    assert env.counts() == (0, 0)


@pytest.mark.parametrize("case", ["other-user", "status", "no-access-token", "not-object"])
def test_unusable_userinfo_fails_without_account(env: Env, kakao: FakeKakao, case: str):
    if case == "other-user":
        kakao.userinfo = {**kakao.userinfo, "sub": "9999"}
    elif case == "status":
        kakao.userinfo_status = 401
    elif case == "no-access-token":
        kakao.access_token = None
    else:
        kakao.userinfo = []
    assert outcome(_login(env, kakao)[1]) == "error=failed"
    assert env.counts() == (0, 0)


def test_kakao_is_enabled_only_with_both_values():
    assert set(build_login_providers(_settings())) == {"kakao"}
    assert build_login_providers(_settings(hoondok_kakao_client_id=" ")) == {}
    assert build_login_providers(_settings(hoondok_kakao_client_secret=None)) == {}


def test_production_requires_https_web_url_when_kakao_enabled():
    production = {"environment": "production", "admin_jwt_secret": SecretStr("x" * 40), "cookie_secure": True}
    _settings(**production, web_frontend_url="https://app.example.com")
    with pytest.raises(ValueError, match="WEB_FRONTEND_URL"):
        _settings(**production, web_frontend_url="http://app.example.com")
