"""Alembic 마이그레이션 환경 설정."""

import asyncio
from logging.config import fileConfig

from sqlalchemy.ext.asyncio import create_async_engine
from sqlmodel import SQLModel

from alembic import context
from app.core.config import settings
from app.modules.admin.answer_term_models import AnswerTermRule  # noqa: F401

# 모든 모델을 import하여 SQLModel.metadata에 등록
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
from app.modules.hoondok.bgm_models import BgmTrack  # noqa: F401
from app.modules.hoondok.hero.models import HeroOverride, HeroUpload  # noqa: F401
from app.modules.hoondok.inquiries.repository import Inquiry  # noqa: F401
from app.modules.hoondok.library_category_models import LibraryCategory, LibraryCategorySeries  # noqa: F401
from app.modules.hoondok.meditate_record_models import MeditationRecordRow  # noqa: F401
from app.modules.hoondok.models import (  # noqa: F401
    ClientErrorEvent,
    ContentRight,
    DailyReading,
    JeongseongPeriod,
    JeongseongReading,
    MissionLog,
    SeriesCover,
)
from app.modules.hoondok.note_models import HoondokNote  # noqa: F401
from app.modules.hoondok.notice_models import Notice, NoticeCategory  # noqa: F401
from app.modules.hoondok.personal_models import UserPersonalRow  # noqa: F401
from app.modules.hoondok.read_range_models import ReadRangeRow  # noqa: F401
from app.modules.hoondok.recent_search_models import RecentSearchRow  # noqa: F401
from app.modules.hoondok.rule_cutover_models import RuleCutoverRow  # noqa: F401
from app.modules.hoondok.share_models import MeditationShare  # noqa: F401
from app.modules.hoondok.source_models import SourceRange, SourceSnapshot  # noqa: F401
from app.modules.hoondok.summary_models import SummaryAsset, SummaryRevision, SummaryUnit  # noqa: F401
from app.modules.hoondok.user_prefs_models import UserPrefsRow  # noqa: F401
from app.modules.hoondok.weekly_bookmark_models import WeeklyBookmarkRow  # noqa: F401
from app.modules.identity.models import User  # noqa: F401
from app.modules.pipeline.ingestion_models import IngestionJob  # noqa: F401

config = context.config

if config.config_file_name is not None:
    fileConfig(config.config_file_name)

target_metadata = SQLModel.metadata


def run_migrations_offline() -> None:
    """오프라인 마이그레이션 (SQL 스크립트 생성용)."""
    context.configure(
        url=settings.database_url.get_secret_value(),
        target_metadata=target_metadata,
        literal_binds=True,
        dialect_opts={"paramstyle": "named"},
    )
    with context.begin_transaction():
        context.run_migrations()


def do_run_migrations(connection):
    # §19.11 O-5 + §21.8 B4 PoC: ALEMBIC_USE_ADVISORY_LOCK=true 시
    # pg_try_advisory_lock 으로 동시 실행 직렬화. 기본 OFF → 기존 동작 그대로.
    from app.core.alembic_support.advisory_lock import is_enabled, run_with_lock

    def _inner(conn):
        context.configure(connection=conn, target_metadata=target_metadata)
        with context.begin_transaction():
            context.run_migrations()

    if is_enabled():
        run_with_lock(connection, _inner)
    else:
        _inner(connection)


async def run_migrations_online() -> None:
    """온라인 마이그레이션 (DB 직접 연결)."""
    engine = create_async_engine(settings.database_url.get_secret_value())
    async with engine.connect() as connection:
        await connection.run_sync(do_run_migrations)
    await engine.dispose()


if context.is_offline_mode():
    run_migrations_offline()
else:
    asyncio.run(run_migrations_online())
