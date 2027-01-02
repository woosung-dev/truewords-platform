"""훈독 DI 조립."""

from collections.abc import Callable
from datetime import date
from typing import Annotated

from fastapi import Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.clock import today_kst
from app.core.common.database import get_async_session
from app.core.config import settings
from app.modules.admin.answer_term_dependencies import get_answer_term_rule_service
from app.modules.admin.answer_term_service import AnswerTermRuleService
from app.modules.chat.dependencies import get_ingestion_repository
from app.modules.chat.repository import ChatRepository
from app.modules.chat.service import ChatService
from app.modules.chatbot.dependencies import get_chatbot_service
from app.modules.chatbot.service import ChatbotService
from app.modules.hoondok.ask.asks_repository import AskRepository
from app.modules.hoondok.ask.asks_service import AskService
from app.modules.hoondok.ask.public_questions_repository import PublicQuestionRepository
from app.modules.hoondok.ask.public_questions_service import PublicQuestionAdminService, PublicQuestionService
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_service import CardAdminService, CardService
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository
from app.modules.hoondok.collections.collections_service import CardCollectionService
from app.modules.hoondok.library_categories.library_categories_repository import LibraryCategoryRepository
from app.modules.hoondok.library_categories.library_categories_service import LibraryCategoryAdminService
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.notes.notes_repository import NoteRepository
from app.modules.hoondok.notes.notes_service import NoteService
from app.modules.hoondok.notices.notices_repository import NoticeRepository
from app.modules.hoondok.notices.notices_service import NoticeAdminService, NoticeService
from app.modules.hoondok.notify.notifications_repository import NotificationRepository
from app.modules.hoondok.notify.notifications_service import NotificationService
from app.modules.hoondok.official.official_repository import OfficialJeongseongRepository
from app.modules.hoondok.official.official_service import OfficialJeongseongService
from app.modules.hoondok.personal.personal_repository import UserPersonalRepository
from app.modules.hoondok.personal.personal_service import UserPersonalService
from app.modules.hoondok.practice.repository import (
    DailyReadingRepository,
    JeongseongClosingRepository,
    JeongseongRepository,
    MissionLogRepository,
)
from app.modules.hoondok.practice.service import (
    HoondokService,
    JeongseongClosingService,
    JeongseongService,
    MissionService,
)
from app.modules.hoondok.practice.together_service import TogetherService
from app.modules.hoondok.read_ranges.read_ranges_repository import ReadRangeRepository
from app.modules.hoondok.read_ranges.read_ranges_service import ReadRangeService
from app.modules.hoondok.reading.journey_repository import JourneyRepository
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.reading.library_service import LibraryService
from app.modules.hoondok.reading.reading_content import ReaderContent
from app.modules.hoondok.reading.tts_repository import TtsRepository
from app.modules.hoondok.reading.tts_service import TtsService
from app.modules.hoondok.recent_searches.recent_searches_repository import RecentSearchRepository
from app.modules.hoondok.recent_searches.recent_searches_service import RecentSearchService
from app.modules.hoondok.share.share_repository import MeditationShareRepository
from app.modules.hoondok.stats.stats_repository import HoondokStatsRepository
from app.modules.hoondok.stats.stats_service import HoondokStatsService
from app.modules.hoondok.user_prefs.user_prefs_repository import UserPrefsRepository
from app.modules.hoondok.user_prefs.user_prefs_service import UserPrefsService
from app.modules.hoondok.voice_skip.corpus import CorpusCache
from app.modules.hoondok.voice_skip.voice_skip_repository import VoiceSkipRepository
from app.modules.hoondok.voice_skip.voice_skip_service import VoiceSkipService
from app.modules.hoondok.weekly.weekly_repository import WeeklyBookmarkRepository
from app.modules.hoondok.weekly.weekly_service import WeeklyBookmarkService
from app.modules.identity.repository import lock_against_deletion
from app.modules.pipeline.facade import IngestionJobRepository
from app.modules.qdrant import get_raw_client  # raw httpx — SDK HTTP/2 hang 회피 (docs/dev-log/47)


async def no_store(response: Response) -> None:
    """본인 기록 라우터에 붙인다 — 본인 기록이라 브라우저·중간 캐시에 남기지 않는다."""
    response.headers["Cache-Control"] = "private, no-store"


async def get_hoondok_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> DailyReadingRepository:
    return DailyReadingRepository(session)


async def get_hoondok_service(
    repo: Annotated[DailyReadingRepository, Depends(get_hoondok_repository)],
) -> HoondokService:
    return HoondokService(repo)


async def get_mission_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> MissionLogRepository:
    return MissionLogRepository(session)


async def get_mission_service(
    repo: Annotated[MissionLogRepository, Depends(get_mission_repository)],
    readings: Annotated[DailyReadingRepository, Depends(get_hoondok_repository)],
) -> MissionService:
    # 연속일(API-HD-004)이 편성 없는 날을 건너뛰려고 편성 리포를 함께 받는다. 같은 요청 세션을 공유한다.
    return MissionService(repo, readings)


async def get_together_service(
    repo: Annotated[MissionLogRepository, Depends(get_mission_repository)],
) -> TogetherService:
    return TogetherService(
        repo,
        min_count=settings.hoondok_together_min_count,
        cache_seconds=settings.hoondok_together_cache_seconds,
    )


async def get_jeongseong_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> JeongseongRepository:
    return JeongseongRepository(session)


def get_today_fn() -> Callable[[], date]:
    """KST 오늘 함수. 테스트는 이 의존성을 덮어써 날짜를 고정한다(운영 코드에 시계 오버라이드 없음)."""
    return today_kst


async def get_jeongseong_service(
    repo: Annotated[JeongseongRepository, Depends(get_jeongseong_repository)],
    missions: Annotated[MissionLogRepository, Depends(get_mission_repository)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> JeongseongService:
    # get_async_session 은 요청당 캐시되므로 리포들은 같은 세션을 공유한다.
    return JeongseongService(repo, missions, today_fn=today_fn)


async def get_official_jeongseong_service(
    session: Annotated[AsyncSession, Depends(get_async_session)],
    jeongseong: Annotated[JeongseongService, Depends(get_jeongseong_service)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> OfficialJeongseongService:
    return OfficialJeongseongService(
        OfficialJeongseongRepository(session),
        jeongseong,
        min_count=settings.hoondok_together_min_count,
        today_fn=today_fn,
    )


async def get_journey_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> JourneyRepository:
    return JourneyRepository(session)


async def get_library_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> LibraryRepository:
    return LibraryRepository(session)


async def get_library_service(
    repo: Annotated[LibraryRepository, Depends(get_library_repository)],
) -> LibraryService:
    return LibraryService(repo, get_raw_client())


async def get_library_category_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> LibraryCategoryRepository:
    return LibraryCategoryRepository(session)


async def get_library_category_admin_service(
    repo: Annotated[LibraryCategoryRepository, Depends(get_library_category_repository)],
) -> LibraryCategoryAdminService:
    return LibraryCategoryAdminService(repo)


# 관리자가 정규식을 고치는 동안 공개한 책의 글을 한 번만 받아 둔다.
_voice_skip_corpus = CorpusCache()


async def get_voice_skip_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> VoiceSkipRepository:
    return VoiceSkipRepository(session)


async def get_voice_skip_service(
    repo: Annotated[VoiceSkipRepository, Depends(get_voice_skip_repository)],
) -> VoiceSkipService:
    return VoiceSkipService(repo, get_raw_client(), _voice_skip_corpus)


async def get_journey_service(
    repo: Annotated[JourneyRepository, Depends(get_journey_repository)],
    periods: Annotated[JeongseongRepository, Depends(get_jeongseong_repository)],
    library: Annotated[LibraryRepository, Depends(get_library_repository)],
    categories: Annotated[LibraryCategoryRepository, Depends(get_library_category_repository)],
    skips: Annotated[VoiceSkipRepository, Depends(get_voice_skip_repository)],
) -> JourneyService:
    # 장 목차(ENT-HD-010)는 서고 리포가 읽는다 — API-HD-016 의 section 동봉에 필요하다.
    # 서고 분류(ENT-HD-041·042)는 API-HD-014 의 categories·works[].category 에 쓴다.
    return JourneyService(repo, get_raw_client(), periods, library=library, categories=categories, skips=skips)


async def get_tts_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> TtsRepository:
    return TtsRepository(session)


async def get_tts_service(
    repo: Annotated[TtsRepository, Depends(get_tts_repository)],
    journey: Annotated[JourneyRepository, Depends(get_journey_repository)],
    library: Annotated[LibraryRepository, Depends(get_library_repository)],
    skips: Annotated[VoiceSkipRepository, Depends(get_voice_skip_repository)],
) -> TtsService:
    key = settings.google_tts_api_key
    return TtsService(
        repo,
        ReaderContent(journey, get_raw_client(), library, skips),
        api_key=key.get_secret_value() if key else None,
        monthly_limit=settings.hoondok_tts_monthly_char_limit,
        user_daily_limit=settings.hoondok_tts_user_daily_char_limit,
        cache_dir=settings.hoondok_tts_cache_dir,
    )


async def get_notification_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> NotificationRepository:
    return NotificationRepository(session)


async def get_notification_service(
    repo: Annotated[NotificationRepository, Depends(get_notification_repository)],
) -> NotificationService:
    return NotificationService(repo)


async def get_card_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> CardRepository:
    return CardRepository(session)


async def get_card_service(repo: Annotated[CardRepository, Depends(get_card_repository)]) -> CardService:
    return CardService(repo)


async def get_card_admin_service(repo: Annotated[CardRepository, Depends(get_card_repository)]) -> CardAdminService:
    return CardAdminService(repo)


async def get_meditation_record_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> MeditationRecordRepository:
    return MeditationRecordRepository(session)


async def get_meditation_record_service(
    repo: Annotated[MeditationRecordRepository, Depends(get_meditation_record_repository)],
    missions: Annotated[MissionLogRepository, Depends(get_mission_repository)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> MeditationRecordService:
    return MeditationRecordService(repo, missions, today_fn)


async def get_weekly_bookmark_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> WeeklyBookmarkRepository:
    return WeeklyBookmarkRepository(session)


async def get_weekly_bookmark_service(
    repo: Annotated[WeeklyBookmarkRepository, Depends(get_weekly_bookmark_repository)],
    cards: Annotated[CardRepository, Depends(get_card_repository)],
    missions: Annotated[MissionLogRepository, Depends(get_mission_repository)],
    records: Annotated[MeditationRecordService, Depends(get_meditation_record_service)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> WeeklyBookmarkService:
    # 엮인 줄은 네 단계 훈독 서비스의 권리 판정을 그대로 쓴다. 리포들은 같은 요청 세션을 공유한다.
    return WeeklyBookmarkService(repo, CardService(cards, today_fn), records, missions, today_fn)


async def get_card_collection_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> CardCollectionRepository:
    return CardCollectionRepository(session)


async def get_card_collection_service(
    repo: Annotated[CardCollectionRepository, Depends(get_card_collection_repository)],
    cards: Annotated[CardService, Depends(get_card_service)],
    meditations: Annotated[MeditationRecordService, Depends(get_meditation_record_service)],
) -> CardCollectionService:
    # 남긴 훈독 카드(API-HD-108)의 거름을 그대로 쓰려고 네 단계 훈독 서비스를 함께 넘긴다.
    return CardCollectionService(repo, cards, meditations)


async def get_jeongseong_closing_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> JeongseongClosingRepository:
    return JeongseongClosingRepository(session)


async def get_jeongseong_closing_service(
    repo: Annotated[JeongseongClosingRepository, Depends(get_jeongseong_closing_repository)],
    cards: Annotated[CardRepository, Depends(get_card_repository)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> JeongseongClosingService:
    return JeongseongClosingService(repo, CardService(cards, today_fn), today_fn=today_fn)


async def get_notice_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> NoticeRepository:
    return NoticeRepository(session)


async def get_notice_service(repo: Annotated[NoticeRepository, Depends(get_notice_repository)]) -> NoticeService:
    return NoticeService(repo)


async def get_notice_admin_service(
    repo: Annotated[NoticeRepository, Depends(get_notice_repository)],
) -> NoticeAdminService:
    return NoticeAdminService(repo)


async def get_public_question_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> PublicQuestionRepository:
    return PublicQuestionRepository(session)


async def get_public_question_service(
    repo: Annotated[PublicQuestionRepository, Depends(get_public_question_repository)],
) -> PublicQuestionService:
    return PublicQuestionService(repo)


async def get_public_question_admin_service(
    repo: Annotated[PublicQuestionRepository, Depends(get_public_question_repository)],
) -> PublicQuestionAdminService:
    return PublicQuestionAdminService(repo)


async def get_ask_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> AskRepository:
    return AskRepository(session)


async def get_ask_service(repo: Annotated[AskRepository, Depends(get_ask_repository)]) -> AskService:
    """목록·상세·횟수 조회용 — 채팅 파이프라인(캐시 lazy init 포함)을 조립하지 않는다."""
    return AskService(repo, None, daily_limit=settings.hoondok_ask_daily_limit)


async def get_ask_chat_service(
    session: Annotated[AsyncSession, Depends(get_async_session)],
    chatbot_service: Annotated[ChatbotService, Depends(get_chatbot_service)],
    ingestion_repo: Annotated[IngestionJobRepository, Depends(get_ingestion_repository)],
    term_rule_service: Annotated[AnswerTermRuleService, Depends(get_answer_term_rule_service)],
) -> ChatService:
    """훈독 AI 질문용 채팅 파이프라인 — 시맨틱 캐시를 끈다(cache_service=None, 조회·저장 모두).

    캐시는 사용자 구분 없이 공유된다. 켜 두면 비공개 질문 원문과 답이 Qdrant 에 남아 계정·대화 삭제 뒤에도 TTL(7일) 동안
    보관되고, 비슷한 첫 질문을 한 다른 계정에 그 답이 그대로 나갈 수 있다(비공개 = 내 계정에서만, DEC-PWA-025 2차).
    """
    return ChatService(
        chat_repo=ChatRepository(session, owner_guard=lock_against_deletion),
        chatbot_service=chatbot_service,
        cache_service=None,
        ingestion_repo=ingestion_repo,
        term_rule_service=term_rule_service,
    )


async def get_ask_stream_service(
    repo: Annotated[AskRepository, Depends(get_ask_repository)],
    chat: Annotated[ChatService, Depends(get_ask_chat_service)],
) -> AskService:
    # get_async_session 은 요청당 캐시되므로 횟수 차감·답 기록과 채팅 파이프라인이 같은 세션을 쓴다.
    return AskService(repo, chat, daily_limit=settings.hoondok_ask_daily_limit)


async def get_hoondok_stats_service(
    session: Annotated[AsyncSession, Depends(get_async_session)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> HoondokStatsService:
    """API-HD-073 관리자 오늘 운영 요약."""
    return HoondokStatsService(HoondokStatsRepository(session), today_fn)


async def get_meditation_share_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> MeditationShareRepository:
    return MeditationShareRepository(session)


async def get_note_repository(session: Annotated[AsyncSession, Depends(get_async_session)]) -> NoteRepository:
    return NoteRepository(session)


async def get_note_service(
    repo: Annotated[NoteRepository, Depends(get_note_repository)],
    today_fn: Annotated[Callable[[], date], Depends(get_today_fn)],
) -> NoteService:
    return NoteService(repo, today_fn)


async def get_read_range_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> ReadRangeRepository:
    return ReadRangeRepository(session)


async def get_read_range_service(
    repo: Annotated[ReadRangeRepository, Depends(get_read_range_repository)],
) -> ReadRangeService:
    return ReadRangeService(repo)


async def get_user_prefs_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> UserPrefsRepository:
    return UserPrefsRepository(session)


async def get_user_prefs_service(
    repo: Annotated[UserPrefsRepository, Depends(get_user_prefs_repository)],
) -> UserPrefsService:
    return UserPrefsService(repo)


async def get_user_personal_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> UserPersonalRepository:
    return UserPersonalRepository(session)


async def get_user_personal_service(
    repo: Annotated[UserPersonalRepository, Depends(get_user_personal_repository)],
) -> UserPersonalService:
    return UserPersonalService(repo)


async def get_recent_search_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> RecentSearchRepository:
    return RecentSearchRepository(session)


async def get_recent_search_service(
    repo: Annotated[RecentSearchRepository, Depends(get_recent_search_repository)],
) -> RecentSearchService:
    return RecentSearchService(repo)
