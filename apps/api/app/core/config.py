from typing import Literal

from pydantic import SecretStr, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # 환경 구분
    environment: str = "development"  # development | production
    # Sentry 오류 추적(처리 안 된 예외만). 비우면 꺼진다 — 로컬·CI·테스트 기본값. 운영 값은 VM .env 에만 둔다.
    sentry_dsn: SecretStr | None = None

    # AI
    gemini_api_key: SecretStr
    # 답 쓰기 전용 유료 키. 있으면 채팅 답만 이 키와 Helium 으로 쓰고, 비어 있으면 위 키와 기본 모델로 쓴다.
    gemini_helium_api_key: SecretStr | None = None

    # Qdrant
    qdrant_url: str = "http://localhost:6333"
    qdrant_api_key: SecretStr | None = None
    # Phase 2.4 (dev-log 51) — 운영 청킹은 Recursive(v5, langchain RecursiveCharacterTextSplitter 700/150)
    collection_name: str = "malssum_poc_v5"
    # sparse(BM25) 토크나이저. whitespace = 기존 동작(공백 분리), kiwi = 한국어 형태소 분석.
    # kiwi 는 같은 토크나이저로 sparse 를 다시 만든 컬렉션(scripts/build_sparse_collection.py)과 함께 켠다.
    sparse_tokenizer: Literal["whitespace", "kiwi"] = "whitespace"
    # kiwi 일 때 BM25 평균 문서 길이. 로컬 12개 문서 17,897 청크의 평균 토큰 수(약 90)에 가까운 값이고, 로컬 비교도 88 로 돌렸다.
    sparse_avg_len: float = 88.0

    # PostgreSQL
    database_url: SecretStr = SecretStr("postgresql+asyncpg://truewords:truewords@localhost:5432/truewords")

    # Admin JWT
    admin_jwt_secret: SecretStr = SecretStr("change-me-in-production")
    admin_jwt_algorithm: str = "HS256"
    admin_jwt_expire_minutes: int = 60 * 24  # 24시간

    # 훈독 일반 사용자 JWT (쿠키 hoondok_token, aud="hoondok"). 서명 키는 admin 과 공유하고 aud 로 분리한다.
    hoondok_jwt_expire_minutes: int = 60 * 24 * 7  # 7일 (PLAN-HD-001 §10, 2026-09-16)

    # 훈독 구글 로그인(OIDC). 두 값이 모두 있어야 켜진다 — 하나라도 비면 /oauth/google/* 는 404 OAUTH_PROVIDER_UNAVAILABLE.
    # redirect URI 는 `{WEB_FRONTEND_URL}/api/backend/hoondok/auth/oauth/google/callback` 로 고정이라 콘솔에 같은 값을 등록한다.
    hoondok_google_client_id: str | None = None
    hoondok_google_client_secret: SecretStr | None = None

    # 훈독 카카오 로그인(OIDC). 켜지는 조건·redirect URI 규칙은 구글과 같다(경로만 oauth/kakao/callback).
    hoondok_kakao_client_id: str | None = None  # 카카오 앱의 REST API 키
    hoondok_kakao_client_secret: SecretStr | None = None
    # 협회 소유 카카오 앱 "훈독" ID(공개 값). 회원번호가 앱 단위라 계정 키에 들어간다 — 바꾸면 기존 카카오 가입자를 못 찾는다.
    hoondok_kakao_app_id: str = "1716143"

    # 훈독 Web Push (PLAN-HD-006). 3값이 모두 있어야 구독이 열린다 — 하나라도 비면 기능 OFF(구독 409 PUSH_DISABLED).
    # 공개 키만 클라이언트에 내려간다(API-HD-019). 비밀 키·subject 는 발송기(sub-PR B)만 쓴다.
    hoondok_vapid_public_key: str | None = None  # base64url (uncompressed P-256)
    hoondok_vapid_private_key: SecretStr | None = None
    hoondok_vapid_subject: str | None = None  # "mailto:..." 또는 https URL

    # 훈독 "함께 읽는 사람들" 1단계 익명 숫자 (PLAN-HD-009, API-HD-029).
    # 오늘 훈독하기 완료자가 이 수 미만이면 숫자를 내려보내지 않는다(count=null). 캐시 0 = 매 요청 집계(테스트용).
    # 공식 정성 참여 식구 수(API-HD-132)도 같은 값을 쓴다(DEC-PWA-040).
    hoondok_together_min_count: int = 10
    hoondok_together_cache_seconds: float = 60.0

    # 훈독 AI 질문 하루 횟수 (DEC-PWA-025 2차). 계정별 KST 날짜 단위, 답 요청 1회 = 1회(이어 묻기 포함).
    # 넘으면 429 ASK_DAILY_LIMIT. LLM 비용 상한용이며 IP 단위 채팅 rate limit 과 별개다.
    hoondok_ask_daily_limit: int = 5

    # 훈독 AI 낭독 목소리 (PLAN-HD-011). Google Cloud Text-to-Speech(Chirp 3 HD) API 키가 없으면 기능 OFF —
    # 음성 API 는 503 TTS_DISABLED, 클라이언트는 브라우저 음성으로 돌아간다. 키는 VM .env 에만 둔다.
    google_tts_api_key: SecretStr | None = None
    # 달(America/Los_Angeles — Google 청구 달)마다 새로 합성하는 글자 수 상한. Chirp 3 HD 무료 한도 100만 자의 90%.
    # 캐시 적중은 세지 않는다.
    hoondok_tts_monthly_char_limit: int = 900_000
    # 사용자 한 명이 최근 24시간에 새로 합성할 수 있는 글자 수. 한 계정이 이번 달 몫을 다 쓰지 못하게 한다.
    # [가정] 3만 자 ≈ 원문 구간 15~20개. 넘으면 429 TTS_USER_LIMIT_EXCEEDED, 클라이언트는 기기 음성으로 읽는다.
    hoondok_tts_user_daily_char_limit: int = 30_000
    # 합성한 단락 mp3 저장 위치. 운영은 컨테이너 밖 볼륨으로 마운트한다(infra/oracle-vm/README.md).
    hoondok_summary_media_dir: str = "var/hoondok-summary-media"
    hoondok_tts_cache_dir: str = "var/hoondok-tts"
    # 관리자 AI 훈독 콘텐츠 생성 모델·시간 상한. 실측 1건 130~137초(thinking 포함)라 기본 Gemini 상한(30초)과 따로 둔다.
    hoondok_ai_daily_model: str = "gemini-4-hydrogen"
    hoondok_ai_daily_timeout_seconds: float = 300.0
    # AI 훈독 그림 저장 위치. 운영은 요약 이미지 볼륨의 ai-daily 하위 폴더를 쓴다(infra/oracle-vm/README.md).
    hoondok_ai_daily_media_dir: str = "var/hoondok-ai-daily-media"
    # 훈독 배경음(그림·음원) 저장 위치. 운영은 요약 이미지 볼륨의 bgm 하위 폴더를 쓴다(infra/oracle-vm/README.md).
    hoondok_bgm_media_dir: str = "var/hoondok-bgm-media"
    # 말씀 서고 저작물 표지 그림 저장 위치. 운영은 요약 이미지 볼륨의 series-covers 하위 폴더를 쓴다(infra/oracle-vm/README.md).
    hoondok_series_cover_media_dir: str = "var/hoondok-series-cover-media"

    def is_hoondok_google_enabled(self) -> bool:
        """구글 client id·secret 이 모두 설정되고 공백이 아닐 때만 True."""
        secret = self.hoondok_google_client_secret
        return bool(
            (self.hoondok_google_client_id or "").strip() and (secret.get_secret_value().strip() if secret else "")
        )

    def is_hoondok_kakao_enabled(self) -> bool:
        """카카오 REST API 키·client secret 이 모두 설정되고 공백이 아닐 때만 True."""
        secret = self.hoondok_kakao_client_secret
        return bool(
            (self.hoondok_kakao_client_id or "").strip() and (secret.get_secret_value().strip() if secret else "")
        )

    def is_hoondok_push_enabled(self) -> bool:
        """VAPID 3값이 모두 설정되고 공백이 아닐 때만 True. 미설정이면 구독 API 가 열리지 않는다."""
        private = self.hoondok_vapid_private_key
        return bool(
            (self.hoondok_vapid_public_key or "").strip()
            and (private.get_secret_value().strip() if private else "")
            and (self.hoondok_vapid_subject or "").strip()
        )

    # ponytail: 레드팀 시연 한시 관리자 게이트 — admin API 를 허용할 단 하나의 계정 이메일.
    # 시연 종료 후 AdminRole 기반 권한으로 교체/삭제. 코드에 개인 이메일을 두지 않으려고
    # env(DEMO_ADMIN_EMAIL)로 받는다. 비어 있으면 아무도 게이트를 통과하지 못한다 —
    # admin API 전부 403, 채팅은 영향 없음. 운영 VM .env 에 반드시 설정한다.
    demo_admin_email: str = ""

    # 독립 web/admin origin (CORS). 쿠키의 host 범위는 포트로 분리되지 않는다.
    admin_frontend_url: str = "http://localhost:3001"
    web_frontend_url: str = "http://localhost:3000"
    # 같은 웹을 함께 여는 추가 origin(쉼표 구분, 예: 협회 도메인). 소셜 로그인 콜백은 요청이 들어온 주소를 쓴다.
    web_frontend_extra_urls: str = ""

    # Cookie 보안 (운영 환경에서 True)
    cookie_secure: bool = False

    # Safety 설정
    safety_max_query_length: int = 1000
    rate_limit_max_requests: int = 20
    rate_limit_window_seconds: int = 60

    # Gemini hard timeout (audit 2차 S-4, 2026-05-15)
    # 동시 요청 시 Gemini 무한 대기로 인한 Cloud Run concurrency 잠김 차단.
    # generate_text: 단발 호출 — 일반 5~15초 latency, 30초 cutoff.
    # generate_text_stream: 전체 stream 누적 — 일반 10~30초, 60초 cutoff.
    gemini_generate_timeout_seconds: float = 30.0
    gemini_stream_timeout_seconds: float = 60.0

    # 근거가 약하면 답하지 않기. 재순위 최고점이 이 값 미만이면 생성하지 않고 안내문으로 답한다. None = 꺼짐(기본), 권장 0.5.
    answer_gate_min_rerank_score: float | None = None

    # Semantic Cache 설정
    cache_collection_name: str = "semantic_cache"
    cache_threshold: float = 0.88
    cache_ttl_days: int = 7

    # 임베딩 파이프라인
    # GEMINI_TIER 하나로 무료/유료 전환. 개별 override도 가능.
    #   embed_max_chars_per_batch → TPM 방어 (분당 토큰)
    #   embed_batch_sleep         → RPM 방어 (분당 요청)
    gemini_tier: str = "free"  # free | paid

    # 개별 override용 (설정하지 않으면 gemini_tier 프리셋 적용)
    embed_max_chars_per_batch: int | None = None
    embed_batch_sleep: float | None = None

    # audit 2차 P-5 (2026-05-15, Agent B P1 5/10): dict literal → SettingsConfigDict
    # pydantic_settings 권장 패턴. mypy/IDE 타입 힌트 작동 + future-proof.
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    @model_validator(mode="after")
    def apply_gemini_tier_presets(self):
        """GEMINI_TIER 프리셋 적용. 개별 환경변수가 설정되면 그 값을 우선 사용."""
        presets = {
            "free": {
                "embed_max_chars_per_batch": 31000,  # TPM 30K × 70%
                "embed_batch_sleep": 60.0,  # TPM 윈도우 리셋 대기
            },
            "paid": {
                "embed_max_chars_per_batch": 900000,  # TPM 1M (사실상 무제한)
                "embed_batch_sleep": 3.0,  # RPM 3K 여유
            },
        }
        tier = presets.get(self.gemini_tier, presets["free"])
        for key, default in tier.items():
            if getattr(self, key) is None:
                object.__setattr__(self, key, default)
        return self

    @model_validator(mode="after")
    def validate_production(self):
        """프로덕션 환경에서 보안 필수값 검증."""
        if self.environment == "production":
            secret = self.admin_jwt_secret.get_secret_value()
            if secret == "change-me-in-production":
                raise ValueError("ADMIN_JWT_SECRET must be changed in production")
            # HS256 키는 256비트 이상이어야 한다(RFC 7518 §3.2). 비었거나 짧으면 관리자 토큰을 위조할 수 있다.
            if len(secret.strip()) < 32:
                raise ValueError("ADMIN_JWT_SECRET must be at least 32 characters in production")
            if not self.cookie_secure:
                raise ValueError("COOKIE_SECURE must be True in production")
            is_social_login_enabled = self.is_hoondok_google_enabled() or self.is_hoondok_kakao_enabled()
            if is_social_login_enabled and not self.web_frontend_url.strip().lower().startswith("https://"):
                raise ValueError("WEB_FRONTEND_URL must be https when Google or Kakao login is enabled in production")
        return self

    def web_frontend_origins(self) -> list[str]:
        """기본 웹 origin 을 맨 앞에 두고 추가 origin 을 잇는다(끝 슬래시 제거, 중복 제거)."""
        raw = [self.web_frontend_url, *self.web_frontend_extra_urls.split(",")]
        return list(dict.fromkeys(o.strip().rstrip("/") for o in raw if o.strip()))


settings = Settings()
