import logging
from contextlib import asynccontextmanager

# 앱 로거가 INFO 레벨 출력하도록 기본 설정
logging.basicConfig(level=logging.INFO, format="%(asctime)s %(name)s %(levelname)s %(message)s")

import asyncio

from fastapi import Depends, FastAPI
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.openapi.utils import get_openapi
from pydantic.json_schema import models_json_schema

from app.core.common.body_limits import DEFAULT_BODY_LIMIT
from app.core.common.database import engine, init_db
from app.core.common.event_loop import (
    set_main_loop as set_ingest_main_loop,  # audit 2차 B-3 — data_router re-export chain 정리
)
from app.core.config import settings
from app.core.sentry import init_sentry
from app.modules.admin.ingest_worker import shutdown_worker as shutdown_ingest_worker
from app.modules.qdrant.factory import get_raw_client

logger = logging.getLogger(__name__)
from app.core.common.exception_handlers import (
    ask_daily_limit_handler,
    embedding_failed_handler,
    identity_error_handler,
    input_blocked_handler,
    push_disabled_handler,
    rate_limit_handler,
    request_validation_handler,
    search_failed_handler,
    session_ownership_handler,
    tts_error_handler,
    unhandled_exception_handler,
)
from app.core.common.middleware import HoondokAccessLogFilter, RequestIdMiddleware
from app.modules.admin.analytics_router import router as analytics_router
from app.modules.admin.answer_term_router import admin_router as answer_terms_admin_router
from app.modules.admin.data_router import router as admin_data_router
from app.modules.admin.dependencies import require_admin_gate
from app.modules.admin.rag_trace_router import router as rag_trace_router
from app.modules.admin.router import router as admin_router
from app.modules.chat.exceptions import SessionOwnershipError
from app.modules.chat.router import router as chat_router
from app.modules.chat.stream_schemas import STREAM_EVENT_MODELS
from app.modules.chatbot.router import admin_router as chatbot_admin_router
from app.modules.chatbot.router import router as chatbot_router
from app.modules.datasource.chunks_router import chunks_router
from app.modules.datasource.router import router as datasource_router
from app.modules.hoondok.ask.asks_router import router as hoondok_asks_router
from app.modules.hoondok.ask.public_questions_admin_router import public_questions_admin_router
from app.modules.hoondok.ask.public_questions_router import router as hoondok_public_questions_router
from app.modules.hoondok.bgm.bgm_router import admin_router as bgm_admin_router
from app.modules.hoondok.bgm.bgm_router import router as hoondok_bgm_router
from app.modules.hoondok.cards.cards_admin_router import cards_admin_router
from app.modules.hoondok.cards.cards_router import router as hoondok_cards_router
from app.modules.hoondok.collections.collections_router import router as hoondok_collections_router
from app.modules.hoondok.content_admin.ai_daily_router import admin_router as ai_daily_admin_router
from app.modules.hoondok.content_admin.ai_daily_router import router as ai_daily_router
from app.modules.hoondok.content_admin.rights_admin_router import router as rights_admin_router
from app.modules.hoondok.content_admin.source_router import router as source_admin_router
from app.modules.hoondok.content_admin.summary_router import admin_router as summary_admin_router
from app.modules.hoondok.content_admin.summary_router import router as summary_router
from app.modules.hoondok.exceptions import AskDailyLimitError, PushDisabledError, TtsError
from app.modules.hoondok.hero.router import admin_router as hero_admin_router
from app.modules.hoondok.hero.router import router as hero_router
from app.modules.hoondok.inquiries.router import admin_router as inquiries_admin_router
from app.modules.hoondok.inquiries.router import router as inquiries_router
from app.modules.hoondok.library_categories.library_categories_admin_router import library_categories_admin_router
from app.modules.hoondok.meditate_record.record_router import router as hoondok_meditate_record_router
from app.modules.hoondok.notes.notes_router import router as hoondok_notes_router
from app.modules.hoondok.notices.notices_admin_router import notices_admin_router
from app.modules.hoondok.notices.notices_router import router as hoondok_notices_router
from app.modules.hoondok.notify.client_errors import router as client_errors_router
from app.modules.hoondok.notify.notifications_router import router as hoondok_notifications_router
from app.modules.hoondok.official.official_admin_router import official_admin_router
from app.modules.hoondok.official.official_router import official_router as hoondok_official_router
from app.modules.hoondok.personal.personal_router import router as hoondok_personal_router
from app.modules.hoondok.practice.router import router as hoondok_router
from app.modules.hoondok.read_ranges.read_ranges_router import router as hoondok_read_ranges_router
from app.modules.hoondok.reading.journey_router import router as journey_router
from app.modules.hoondok.reading.library_router import router as hoondok_library_router
from app.modules.hoondok.reading.tts_router import router as hoondok_tts_router
from app.modules.hoondok.recent_searches.recent_searches_router import router as hoondok_recent_searches_router
from app.modules.hoondok.share.share_router import admin_router as meditation_share_admin_router
from app.modules.hoondok.share.share_router import router as hoondok_share_router
from app.modules.hoondok.stats.stats_admin_router import stats_admin_router
from app.modules.hoondok.user_prefs.user_prefs_router import router as hoondok_user_prefs_router
from app.modules.hoondok.voice_skip.voice_skip_router import voice_skip_admin_router
from app.modules.hoondok.weekly.weekly_router import router as hoondok_weekly_router
from app.modules.identity.exceptions import IdentityError
from app.modules.identity.router import router as identity_router
from app.modules.safety.exceptions import InputBlockedError, RateLimitExceededError
from app.modules.search.exceptions import EmbeddingFailedError, SearchFailedError


@asynccontextmanager
async def lifespan(app: FastAPI):
    """앱 시작 시 DB만 초기화. 캐시 컬렉션은 첫 요청 시 lazy init.

    NOTE: 캐시 컬렉션 ensure를 lifespan에서 호출하지 않는 이유 —
    Cloud Run cold start 직후 lifespan 시점에 qdrant-client(httpx[http2])가
    Cloudflare Tunnel에 connect할 때 일관 ConnectTimeout이 발생함.
    동일 클라이언트가 warm path(첫 chat 요청 이후)에선 정상 동작.
    Google Cloud 공식도 startup eager init보다 lazy 패턴을 권장.
    상세: docs/dev-log/46-qdrant-cache-cold-start-debug.md
    """
    # 워커 스레드가 DB 호출을 위임할 수 있도록 메인 event loop 참조 저장.
    # AsyncEngine connection pool은 단일 loop에 바인딩되므로 필수.
    set_ingest_main_loop(asyncio.get_running_loop())

    try:
        await init_db()
    except Exception as e:
        logger.warning("init_db 실패 (프로덕션에서는 Alembic 사용): %s", e)

    # 캐시 가용성 플래그는 lazy 평가 (None = 미시도, True/False = 시도 결과)
    app.state.cache_available = None

    yield

    # audit 2차 R-3 + R-4 (2026-05-15): graceful shutdown.
    # Cloud Run SIGTERM → lifespan 종료. R-3 in-flight ingest worker 회수 (sentinel
    # + thread join), R-4 asyncpg connection pool 정리 (engine.dispose).
    try:
        await asyncio.to_thread(shutdown_ingest_worker, timeout=30.0)
    except Exception:
        logger.exception("shutdown_ingest_worker 실패")
    try:
        await engine.dispose()
        logger.info("AsyncEngine connection pool 정리 완료")
    except Exception:
        logger.exception("engine.dispose 실패")
    try:
        await get_raw_client().aclose()
    except Exception:
        logger.exception("Qdrant raw client 정리 실패")


# Sentry 는 앱을 만들기 전에 켠다(FastAPI·Starlette 통합이 앱 생성 시점에 붙는다). DSN 이 없으면 아무것도 하지 않는다.
init_sentry(settings)

app = FastAPI(
    title="TrueWords RAG Platform",
    version="0.2.0",
    lifespan=lifespan,
    max_body_size=DEFAULT_BODY_LIMIT,
)

# 요청 추적 ID 미들웨어
# CORS보다 먼저 추가되어 INNERMOST로 실행됨 (CORS가 OUTERMOST로 runs first)
# CORS preflight 거부에는 request_id가 없지만, 실제 handler 경로(exception handler 포함)에는 정상 동작함
app.add_middleware(RequestIdMiddleware)

# CORS 미들웨어 (명시된 사용자 웹·관리자 origin만 허용)
app.add_middleware(
    CORSMiddleware,
    allow_origins=list(dict.fromkeys([settings.admin_frontend_url, *settings.web_frontend_origins()])),
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*", "X-Requested-With"],
)

# 예외 핸들러 (중앙 집중 — app/core/common/exception_handlers.py)
app.add_exception_handler(InputBlockedError, input_blocked_handler)  # type: ignore[arg-type]
app.add_exception_handler(RateLimitExceededError, rate_limit_handler)  # type: ignore[arg-type]
app.add_exception_handler(SearchFailedError, search_failed_handler)  # type: ignore[arg-type]
app.add_exception_handler(EmbeddingFailedError, embedding_failed_handler)  # type: ignore[arg-type]
app.add_exception_handler(SessionOwnershipError, session_ownership_handler)  # type: ignore[arg-type]
app.add_exception_handler(PushDisabledError, push_disabled_handler)  # type: ignore[arg-type]
app.add_exception_handler(TtsError, tts_error_handler)  # type: ignore[arg-type]
app.add_exception_handler(AskDailyLimitError, ask_daily_limit_handler)  # type: ignore[arg-type]
app.add_exception_handler(IdentityError, identity_error_handler)  # type: ignore[arg-type]

app.add_exception_handler(RequestValidationError, request_validation_handler)

# Catch-all — 반드시 마지막에 등록 (구체 예외 핸들러가 먼저 매칭되도록)
app.add_exception_handler(Exception, unhandled_exception_handler)  # type: ignore[arg-type]

# 공개 라우터
app.include_router(chat_router)
app.include_router(chatbot_router)
app.include_router(journey_router)
app.include_router(client_errors_router)
app.include_router(hero_router)
app.include_router(inquiries_router)
app.include_router(hoondok_router)  # 훈독 공개 읽기 — 비로그인 (PLAN-HD-001 Phase 1)
app.include_router(hoondok_notifications_router)  # 훈독 알림 설정·푸시 구독 (PLAN-HD-006)
app.include_router(hoondok_library_router)  # 훈독 서고 3계층·읽기 기록 (PLAN-HD-007)
app.include_router(summary_router)
app.include_router(ai_daily_router)
app.include_router(hoondok_tts_router)  # 훈독 AI 낭독 목소리 /hoondok/tts/* (PLAN-HD-011)
app.include_router(hoondok_cards_router)  # 오늘의 책갈피 /hoondok/cards·me/cards (PLAN-HD-012)
app.include_router(
    hoondok_collections_router
)  # 나만의 모음 /hoondok/me/collections·me/cards/{id}/collections (API-HD-100~106)
app.include_router(hoondok_notices_router)  # 공지 /hoondok/notices (API-HD-078·079)
app.include_router(hoondok_bgm_router)  # 훈독 배경음 /hoondok/bgm (API-HD-083·084)
app.include_router(hoondok_share_router)  # 훈독 나눔 /hoondok/meditate/shares·me/meditate/share (API-HD-087·088)
app.include_router(hoondok_meditate_record_router)  # 네 단계 훈독 기록 /hoondok/me/meditate/record (API-HD-094)
app.include_router(hoondok_notes_router)  # 한 줄 기록 /hoondok/me/notes (API-HD-113~117)
app.include_router(hoondok_read_ranges_router)  # 읽음 표시 /hoondok/me/read-ranges (API-HD-118·119)
app.include_router(hoondok_user_prefs_router)  # 화면 설정 /hoondok/me/prefs (API-HD-120·121)
app.include_router(hoondok_recent_searches_router)  # 최근 검색 /hoondok/me/recent-searches (API-HD-122~125)
app.include_router(hoondok_personal_router)  # 맞춤 첫 말씀 답 /hoondok/me/personal (API-HD-126~128)
app.include_router(hoondok_weekly_router)  # 이번 주 책갈피 /hoondok/me/weekly-bookmark(s) (API-HD-134~137)
app.include_router(
    hoondok_official_router
)  # 공식 정성 /hoondok/official-jeongseong·me/official-jeongseong (API-HD-132·133·138)
app.include_router(hoondok_public_questions_router)  # 공개 질문 /hoondok/questions·me/questions (DEC-PWA-025)
app.include_router(hoondok_asks_router)  # 훈독 AI 질문 /hoondok/ask/stream·me/asks — 로그인·하루 횟수 (DEC-PWA-025 2차)
app.include_router(identity_router)  # 훈독 계정 /hoondok/auth/* — 쿠키 hoondok_token (Phase 2)

# ponytail: 레드팀 시연 한시 게이트 — dependencies.require_admin_gate 참조. 시연 후 회수.
_ADMIN_GATE = [Depends(require_admin_gate)]

# 관리자 라우터
app.include_router(admin_router)  # /admin/auth/* 는 모든 로그인 계정에 열림 — 게이트는 router.py 개별 route
app.include_router(chatbot_admin_router, dependencies=_ADMIN_GATE)
app.include_router(admin_data_router, dependencies=_ADMIN_GATE)
app.include_router(datasource_router, dependencies=_ADMIN_GATE)
app.include_router(chunks_router)  # 공개 유지 — 채팅 원문보기 모달 (자체 chatbot ACL)
app.include_router(analytics_router, dependencies=_ADMIN_GATE)
app.include_router(rag_trace_router, dependencies=_ADMIN_GATE)  # 파이프라인 추적 /admin/rag-trace (저장 없음)
app.include_router(summary_admin_router, dependencies=_ADMIN_GATE)
app.include_router(ai_daily_admin_router, dependencies=_ADMIN_GATE)
app.include_router(source_admin_router, dependencies=_ADMIN_GATE)
app.include_router(rights_admin_router, dependencies=_ADMIN_GATE)
app.include_router(cards_admin_router, dependencies=_ADMIN_GATE)  # 책갈피 풀 /admin/hoondok/cards (PLAN-HD-012)
app.include_router(bgm_admin_router, dependencies=_ADMIN_GATE)  # 훈독 배경음 /admin/hoondok/bgm (API-HD-085·086)
app.include_router(
    meditation_share_admin_router, dependencies=_ADMIN_GATE
)  # 훈독 나눔 숨김 /admin/hoondok/meditate-shares (API-HD-089·090)
app.include_router(
    notices_admin_router, dependencies=_ADMIN_GATE
)  # 공지·분류 /admin/hoondok/notices·notice-categories (API-HD-080~082)
app.include_router(hero_admin_router, dependencies=_ADMIN_GATE)
app.include_router(inquiries_admin_router, dependencies=_ADMIN_GATE)
app.include_router(
    official_admin_router, dependencies=_ADMIN_GATE
)  # 공식 정성 /admin/hoondok/official-jeongseongs (API-HD-129~131)
app.include_router(
    library_categories_admin_router, dependencies=_ADMIN_GATE
)  # 서고 분류 /admin/hoondok/library-categories (API-HD-148~151)
app.include_router(
    voice_skip_admin_router, dependencies=_ADMIN_GATE
)  # 낭독 제외 항목 /admin/hoondok/voice-skip (API-HD-157~164)
app.include_router(stats_admin_router, dependencies=_ADMIN_GATE)  # 오늘 운영 요약 /admin/hoondok/stats (API-HD-073)
app.include_router(
    public_questions_admin_router, dependencies=_ADMIN_GATE
)  # 공개 질문 검수 /admin/hoondok/questions (DEC-PWA-025)
app.include_router(answer_terms_admin_router, dependencies=_ADMIN_GATE)  # 답변 용어 치환 /admin/answer-term-rules


@app.get("/health")
async def health():
    return {"status": "ok"}


def custom_openapi():
    """REST 자동 계약에 실제 SSE 이벤트 데이터 모델을 문서화한다."""
    if app.openapi_schema is None:
        schema = get_openapi(title=app.title, version=app.version, routes=app.routes)
        _, stream_schema = models_json_schema(
            [(model, "serialization") for model in STREAM_EVENT_MODELS.values()],
            ref_template="#/components/schemas/{model}",
        )
        # Source/FeaturedMalssum은 REST에도 있다. 기존 REST 정의를 유지한다.
        for name, definition in stream_schema["$defs"].items():
            schema["components"]["schemas"].setdefault(name, definition)
        # 훈독 AI 질문(/hoondok/ask/stream)은 /chat/stream 과 같은 이벤트 계약을 쓴다.
        for path in ("/chat/stream", "/hoondok/ask/stream"):
            operation = schema["paths"][path]["post"]
            operation["responses"]["200"]["content"] = {"text/event-stream": {"schema": {"type": "string"}}}
            operation["x-sse-events"] = {
                event: {"$ref": f"#/components/schemas/{model.__name__}"}
                for event, model in STREAM_EVENT_MODELS.items()
            }
        app.openapi_schema = schema
    return app.openapi_schema


app.openapi = custom_openapi

# Uvicorn access logger는 응답 상태와 무관하게 URL query를 기록하므로 필터를 설치한다.
logging.getLogger("uvicorn.access").addFilter(HoondokAccessLogFilter())
