"""PostgreSQL AsyncSession 팩토리. 요청 스코프 + 백그라운드 태스크용."""

from collections.abc import AsyncGenerator
from typing import Annotated

from asyncpg.exceptions import DataError
from fastapi import Depends
from sqlalchemy import event
from sqlalchemy.engine import ExceptionContext
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings

engine = create_async_engine(
    settings.database_url.get_secret_value(),
    echo=False,
    hide_parameters=True,  # 실패한 문장의 바인드 값(기도·기록·질문 원문)이 예외 문구로 로그·Sentry 에 남지 않게
    pool_size=5,
    max_overflow=10,
    # Cloud Run idle 후 Cloud SQL/middlebox가 connection을 끊는 케이스 방어.
    # pre_ping: 사용 직전 SELECT 1 으로 liveness 체크.
    # recycle: 1800s 경과 connection은 재사용하지 않고 새로 발급.
    pool_pre_ping=True,
    pool_recycle=1800,
)


@event.listens_for(engine.sync_engine, "handle_error")
def drop_values_from_error(context: ExceptionContext) -> None:
    """드라이버 문구에 섞인 입력값을 지운다 — hide_parameters 는 SQLAlchemy 가 덧붙이는 값만 가린다.

    값은 DETAIL 줄(`Key (query)=(…)`)과 DataError 첫 줄(`invalid input for query argument $1: '…'`)에 들어온다.
    제약 이름은 첫 줄에 있어 그대로 남는다. 로그는 원인 예외까지 모두 적으므로 연결된 예외를 다 고친다.
    """
    adapted = context.original_exception
    driver = adapted.__cause__
    if isinstance(driver, DataError):
        driver.args = ("입력값을 저장할 수 없다(값은 남기지 않는다)",)
    for error in (adapted, driver):
        if error is not None and "detail" in vars(error):  # Sentry 가 문구 대신 읽는다. 2.1 은 adapted 에도 복사한다
            vars(error)["detail"] = None
    for error in (context.sqlalchemy_exception, adapted):
        if error is None or not error.args:
            continue
        text = str(error.args[0]).partition("\nDETAIL:")[0]
        if isinstance(driver, DataError):
            text = f"{type(driver).__name__}: {driver.args[0]}"
        error.args = (text, *error.args[1:])


async_session_factory = async_sessionmaker(
    engine,
    class_=AsyncSession,
    expire_on_commit=False,
)


async def get_async_session() -> AsyncGenerator[AsyncSession]:
    """요청 스코프 세션. Depends()로 주입."""
    async with async_session_factory() as session:
        yield session


# 요청 하나가 함께 쓰는 DB 세션.
DbSession = Annotated[AsyncSession, Depends(get_async_session)]


# audit 2차 R-5 (2026-05-15, opus 메타 P1 신규 finding): `get_background_session()`
# dead code 제거. apps/api/src + apps/api/tests + apps/api/scripts grep 호출처 0건 —
# `ingestion_service_session_scope` (pipeline/dependencies.py) factory 가 background
# 컨텍스트의 유일한 진입점으로 정착. 함수 보존 시 raw session 패턴이 ad-hoc 사용으로
# 부활할 위험 (leak / 미닫힘) — 명시적 제거.


async def init_db() -> None:
    """테이블 생성 (개발 환경). 프로덕션은 Alembic 마이그레이션 사용."""
    if settings.environment == "production":
        return  # 프로덕션: Alembic으로 관리

    # 모든 모델을 import하여 SQLModel.metadata에 등록
    from app.modules.admin.answer_term_models import AnswerTermRule  # noqa: F401
    from app.modules.admin.models import AdminAuditLog, AdminUser  # noqa: F401
    from app.modules.chat.models import (  # noqa: F401
        AnswerCitation,
        AnswerFeedback,
        ResearchSession,
        SearchEvent,
        SessionMessage,
    )
    from app.modules.chatbot.models import ChatbotConfig  # noqa: F401
    from app.modules.datasource.models import DataSourceCategory  # noqa: F401
    from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule  # noqa: F401
    from app.modules.hoondok.models import DailyReading, JeongseongPeriod, MissionLog  # noqa: F401
    from app.modules.hoondok.notice_models import Notice, NoticeCategory  # noqa: F401
    from app.modules.hoondok.source_models import SourceRange, SourceSnapshot  # noqa: F401
    from app.modules.hoondok.summary_models import SummaryAsset, SummaryRevision, SummaryUnit  # noqa: F401
    from app.modules.identity.models import User, UserIdentity  # noqa: F401

    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all)
