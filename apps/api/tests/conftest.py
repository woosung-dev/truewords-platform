"""테스트 공통 픽스처."""

from unittest.mock import AsyncMock

import pytest


@pytest.fixture(autouse=True)
def _empty_featured_malssum(monkeypatch):
    """테스트는 말씀 풀을 빈 목록으로 고정 — featured_malssum.json 이 로컬에서
    채워져 있어도 pick_malssum_for_answer 가 실제 LLM 을 호출하지 않게 한다.
    말씀 자체를 검증하는 테스트는 각자 monkeypatch 로 _items 를 덮어쓴다(우선)."""
    import app.modules.malssum.service as _malssum

    monkeypatch.setattr(_malssum, "_items", [])


@pytest.fixture(autouse=True)
def _reset_login_limiter():
    """로그인 IP 상한(30회/분)은 프로세스 전역이라 테스트 사이에 비운다 — 모든 TestClient 가 같은 IP 다."""
    from app.modules.safety.middleware import feedback_limiter, login_limiter, question_view_limiter

    login_limiter.reset()
    question_view_limiter.reset()
    feedback_limiter.reset()
    yield
    login_limiter.reset()
    question_view_limiter.reset()
    feedback_limiter.reset()


@pytest.fixture(autouse=True)
def _demo_admin_gate(monkeypatch):
    """시연 관리자 게이트(env DEMO_ADMIN_EMAIL)를 테스트 고정값으로 맞춘다.
    게이트를 통과해야 하는 테스트는 current_admin 의 email 을 이 값으로 둔다.
    미설정·불일치 동작을 검증하는 테스트는 각자 monkeypatch 로 덮어쓴다(우선)."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "demo_admin_email", "demo-admin@example.com")


@pytest.fixture(autouse=True)
def _hoondok_push_off(monkeypatch):
    """훈독 Web Push VAPID 3값을 테스트 기본 미설정으로 고정한다 — 개발자 로컬 apps/api/.env 값이
    구독 테스트에 새지 않게(settings 는 env_file=.env 를 읽는다). 활성 동작을 검증하는 테스트는
    각자 monkeypatch 로 덮어쓴다(우선)."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "hoondok_vapid_public_key", None)
    monkeypatch.setattr(settings, "hoondok_vapid_private_key", None)
    monkeypatch.setattr(settings, "hoondok_vapid_subject", None)


@pytest.fixture(autouse=True)
def _helium_off(monkeypatch):
    """로컬 .env 의 유료 키로 답을 쓰지 않게 기본 OFF 로 둔다. 켜는 테스트는 각자 덮어쓴다."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "gemini_helium_api_key", None)


@pytest.fixture(autouse=True)
def _hoondok_tts_off(monkeypatch, tmp_path):
    """훈독 AI 낭독(GOOGLE_TTS_API_KEY)을 테스트 기본 OFF 로, 캐시 디렉터리는 테스트별 임시 폴더로 고정한다 —
    로컬 .env 의 실제 키로 Google 을 부르거나 저장소 안에 mp3 를 남기지 않게. 켜는 테스트는 각자 덮어쓴다."""
    from app.core.config import settings

    monkeypatch.setattr(settings, "google_tts_api_key", None)
    monkeypatch.setattr(settings, "hoondok_tts_cache_dir", str(tmp_path / "tts-cache"))


@pytest.fixture(autouse=True)
def _hoondok_interest_off(monkeypatch):
    """편성 테스트가 Gemini 임베딩·Qdrant 를 부르지 않도록 '요즘 관심' 갱신을 끈다.

    갱신 자체를 검증하는 테스트는 public_questions_interest.refresh_interest 를 직접 부른다."""
    from app.modules.hoondok.ask import public_questions_service as _svc

    async def _noop(*_args, **_kwargs) -> None:
        return None

    monkeypatch.setattr(_svc, "refresh_interest", _noop)


@pytest.fixture(autouse=True)
def _reset_cache_cooldown():
    """`app.modules.chat.dependencies._cache_last_failure_monotonic` 은 모듈 전역이라
    캐시 lazy init 실패를 유발한 테스트의 타임스탬프가 다음 테스트로 새어나간다.
    쿨다운(5분)이 남아 있는 것처럼 보여 재시도 분기가 엉뚱하게 갈린다.
    각 테스트 전후로 미시도 상태(None)로 되돌린다."""
    import app.modules.chat.dependencies as _deps

    _deps._cache_last_failure_monotonic = None
    yield
    _deps._cache_last_failure_monotonic = None


@pytest.fixture
def mock_qdrant():
    """비동기 Qdrant 클라이언트 목."""
    client = AsyncMock()
    client.query_points = AsyncMock()
    return client


@pytest.fixture
def admin_cookies() -> dict[str, str]:
    """업로드 라우트는 본문을 받기 전에 쿠키를 직접 본다 — get_current_admin 을 덮어써도 유효한 쿠키가 있어야 한다."""
    from app.modules.admin.auth import create_access_token
    from app.modules.admin.dependencies import COOKIE_NAME

    return {COOKIE_NAME: create_access_token({"sub": "00000000-0000-0000-0000-000000000001", "role": "admin"})}
