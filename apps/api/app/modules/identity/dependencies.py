"""훈독 identity DI 조립 + 쿠키 인증. admin/dependencies 를 import 하지 않는다."""

import uuid
from typing import Annotated

from fastapi import Depends, HTTPException, Request, status

from app.core.common.csrf import verify_csrf  # noqa: F401 — 기존 import 경로 유지
from app.core.common.database import DbSession
from app.core.config import settings
from app.modules.admin.auth import decode_access_token
from app.modules.hoondok.ask.asks_repository import AskRepository
from app.modules.hoondok.ask.public_questions_repository import PublicQuestionRepository
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository
from app.modules.hoondok.dependencies import (
    get_ask_repository,
    get_card_collection_repository,
    get_card_repository,
    get_jeongseong_closing_repository,
    get_jeongseong_repository,
    get_library_repository,
    get_meditation_record_repository,
    get_meditation_share_repository,
    get_mission_repository,
    get_note_repository,
    get_notification_repository,
    get_public_question_repository,
    get_read_range_repository,
    get_recent_search_repository,
    get_user_personal_repository,
    get_user_prefs_repository,
    get_weekly_bookmark_repository,
)
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.notes.notes_repository import NoteRepository
from app.modules.hoondok.notify.notifications_repository import NotificationRepository
from app.modules.hoondok.personal.personal_repository import UserPersonalRepository
from app.modules.hoondok.practice.repository import (
    JeongseongClosingRepository,
    JeongseongRepository,
    MissionLogRepository,
)
from app.modules.hoondok.read_ranges.read_ranges_repository import ReadRangeRepository
from app.modules.hoondok.reading.library_repository import LibraryRepository
from app.modules.hoondok.recent_searches.recent_searches_repository import RecentSearchRepository
from app.modules.hoondok.share.share_repository import MeditationShareRepository
from app.modules.hoondok.user_prefs.user_prefs_repository import UserPrefsRepository
from app.modules.hoondok.weekly.weekly_repository import WeeklyBookmarkRepository
from app.modules.identity.models import User
from app.modules.identity.oauth_service import OAuthService
from app.modules.identity.oidc import LoginProvider, build_login_providers
from app.modules.identity.repository import UserIdentityRepository, UserRepository
from app.modules.identity.service import AUDIENCE, AuthSession, IdentityService, UserDataPurger

COOKIE_NAME = "hoondok_token"


def cookie_opts() -> dict:
    """Set-Cookie 옵션. admin_token 과 같은 보안 속성, 만료만 훈독 값(7일)."""
    return {
        "key": COOKIE_NAME,
        "httponly": True,
        "secure": settings.cookie_secure,
        "samesite": "none" if settings.cookie_secure else "lax",
        "path": "/",
    }


async def get_identity_repository(
    session: DbSession,
) -> UserRepository:
    return UserRepository(session)


async def get_user_identity_repository(
    repo: Annotated[UserRepository, Depends(get_identity_repository)],
) -> UserIdentityRepository:
    # 사용자 저장소와 같은 세션을 공유한다 — 가입·연결·계정 삭제가 한 트랜잭션으로 묶인다.
    return UserIdentityRepository(repo.session)


async def get_identity_service(
    repo: Annotated[UserRepository, Depends(get_identity_repository)],
    identities: Annotated[UserIdentityRepository, Depends(get_user_identity_repository)],
) -> IdentityService:
    return IdentityService(repo, identities)


async def get_oauth_service(
    repo: Annotated[UserRepository, Depends(get_identity_repository)],
    identities: Annotated[UserIdentityRepository, Depends(get_user_identity_repository)],
) -> OAuthService:
    return OAuthService(repo, identities)


def get_login_providers() -> dict[str, LoginProvider]:
    """설정된 로그인 제공자. 테스트·E2E 는 dependency_overrides 로 가짜 제공자를 주입한다."""
    return build_login_providers(settings)


async def get_user_data_purgers(
    missions: Annotated[MissionLogRepository, Depends(get_mission_repository)],
    jeongseong_closings: Annotated[JeongseongClosingRepository, Depends(get_jeongseong_closing_repository)],
    jeongseong: Annotated[JeongseongRepository, Depends(get_jeongseong_repository)],
    notifications: Annotated[NotificationRepository, Depends(get_notification_repository)],
    library: Annotated[LibraryRepository, Depends(get_library_repository)],
    cards: Annotated[CardRepository, Depends(get_card_repository)],
    card_collections: Annotated[CardCollectionRepository, Depends(get_card_collection_repository)],
    public_questions: Annotated[PublicQuestionRepository, Depends(get_public_question_repository)],
    asks: Annotated[AskRepository, Depends(get_ask_repository)],
    shares: Annotated[MeditationShareRepository, Depends(get_meditation_share_repository)],
    meditation_records: Annotated[MeditationRecordRepository, Depends(get_meditation_record_repository)],
    notes: Annotated[NoteRepository, Depends(get_note_repository)],
    read_ranges: Annotated[ReadRangeRepository, Depends(get_read_range_repository)],
    user_prefs: Annotated[UserPrefsRepository, Depends(get_user_prefs_repository)],
    recent_searches: Annotated[RecentSearchRepository, Depends(get_recent_search_repository)],
    user_personal: Annotated[UserPersonalRepository, Depends(get_user_personal_repository)],
    weekly_bookmarks: Annotated[WeeklyBookmarkRepository, Depends(get_weekly_bookmark_repository)],
) -> list[UserDataPurger]:
    """계정 삭제(API-HD-011)에서 함께 지울 훈독 리포. identity → hoondok 의존은 이 DI 한 곳에만 둔다.

    get_async_session 은 요청당 캐시되므로 UserRepository 와 같은 세션을 공유하고, 삭제는 사용자 저장 커밋에 묶인다.
    """
    # library = reading_positions·passage_marks·passage_highlights
    # cards = card_receipts (PLAN-HD-012), public_questions = 공개 신청한 질문 (DEC-PWA-025)
    # asks = AI 질문 대화(채팅 세션·메시지·근거 포함)·하루 횟수 (DEC-PWA-025 2차)
    # shares = 훈독 나눔 (DEC-PWA-031), meditation_records = 네 단계 훈독 진행 (API-HD-094)
    # jeongseong_closings = 정성 맺기 (API-HD-097) — 기간을 참조하므로(FK) jeongseong 보다 먼저 지운다
    # card_collections = 나만의 모음·담은 항목 (API-HD-100), notes = 오늘의 한 줄·마음 한 장 한 줄 (API-HD-113)
    # read_ranges = 읽음 표시 (API-HD-118), user_prefs = 화면 설정 (API-HD-120), recent_searches = 최근 검색 (API-HD-122)
    # user_personal = 맞춤 첫 말씀 답 (API-HD-126), weekly_bookmarks = 이번 주 책갈피 (ENT-HD-039)
    return [
        missions,
        jeongseong_closings,
        jeongseong,
        notifications,
        library,
        cards,
        card_collections,
        public_questions,
        asks,
        shares,
        meditation_records,
        notes,
        read_ranges,
        user_prefs,
        recent_searches,
        user_personal,
        weekly_bookmarks,
    ]


def decode_hoondok_session(token: str) -> tuple[uuid.UUID, int] | None:
    """훈독 토큰 → (user id, session_version). aud 가 "hoondok" 이 아니면 None.

    디코더도 aud 를 보지만 목록이면 하나만 맞아도 통과시킨다. 여기서는 정확히 한 값만 받는다.
    sv 가 없으면 0(배포 전 발급된 토큰 호환), 정수가 아니면 위조로 보고 None.
    """
    payload = decode_access_token(token, audience=AUDIENCE)
    if payload is None or payload.get("aud") != AUDIENCE:
        return None
    version = payload.get("sv", 0)
    if isinstance(version, bool) or not isinstance(version, int):
        return None
    try:
        return uuid.UUID(str(payload.get("sub"))), version
    except ValueError:
        return None


async def _authenticate(request: Request, repo: UserRepository) -> AuthSession | None:
    """hoondok_token 이 유효하고 삭제되지 않은 계정이며 sv 가 DB 와 같으면 AuthSession, 아니면 None. admin_token 은 읽지 않는다."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        return None
    session = decode_hoondok_session(token)
    if session is None:
        return None
    user_id, token_version = session
    user = await repo.get_by_id(user_id)
    if user is None or user.deleted_at is not None:
        return None
    if token_version != user.session_version:
        return None  # 로그인 수단이 바뀐 뒤의 옛 세션
    return AuthSession(user=user, token_version=token_version)


async def get_optional_user(
    request: Request,
    repo: Annotated[UserRepository, Depends(get_identity_repository)],
) -> User | None:
    """인증된 User, 아니면 None. 기존 호출자(반환 타입 User)를 유지한다."""
    session = await _authenticate(request, repo)
    return session.user if session is not None else None


# 로그인했으면 회원, 아니면 None.
OptionalUser = Annotated[User | None, Depends(get_optional_user)]


async def get_optional_session(
    request: Request,
    repo: Annotated[UserRepository, Depends(get_identity_repository)],
) -> AuthSession | None:
    """get_optional_user 와 같은 검증 + 검증한 토큰의 sv. 수단 변경 경로가 잠금 뒤 재대조에 쓴다."""
    return await _authenticate(request, repo)


async def get_current_session(session: Annotated[AuthSession | None, Depends(get_optional_session)]) -> AuthSession:
    if session is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다")
    return session


async def get_current_user(user: OptionalUser) -> User:
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="로그인이 필요합니다")
    return user


# 로그인한 회원. 없으면 401.
CurrentUser = Annotated[User, Depends(get_current_user)]
