"""화면 설정 라우터 — /hoondok/me/prefs (API-HD-097). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다. 관리자 API 는 없다."""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.hoondok.user_prefs.repository import UserPrefsRepository
from app.modules.hoondok.user_prefs.schemas import UserPrefs, UserPrefsPatch
from app.modules.hoondok.user_prefs.service import UserPrefsService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


async def get_user_prefs_service(session: AsyncSession = Depends(get_async_session)) -> UserPrefsService:
    return UserPrefsService(UserPrefsRepository(session))


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/prefs", response_model=UserPrefs)
async def get_my_prefs(
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPrefsService = Depends(get_user_prefs_service),
) -> UserPrefs:
    """API-HD-097 내 화면 설정(메뉴 즐겨찾기·카드 모양). 저장한 적이 없으면 빈 값."""
    _no_store(response)
    return await service.mine(user.id)


@router.patch("/me/prefs", response_model=UserPrefs, dependencies=[Depends(verify_csrf)])
async def patch_my_prefs(
    data: UserPrefsPatch,
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPrefsService = Depends(get_user_prefs_service),
) -> UserPrefs:
    """API-HD-097 보낸 칸만 바꾼다. source=device 는 서버 값을 지우지 않고 더하기만 한다. 422 형식."""
    _no_store(response)
    return await service.patch(user.id, data)
