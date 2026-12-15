"""화면 설정 라우터 — /hoondok/me/prefs (API-HD-120·121). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다. 관리자 API 는 없다."""

from fastapi import APIRouter, Depends, Response

from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_user_prefs_service
from app.modules.hoondok.user_prefs.user_prefs_schemas import UserPrefs, UserPrefsPatch
from app.modules.hoondok.user_prefs.user_prefs_service import UserPrefsService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/prefs", response_model=UserPrefs)
async def get_my_prefs(
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPrefsService = Depends(get_user_prefs_service),
) -> UserPrefs:
    """API-HD-120 내 화면 설정. 저장한 적이 없으면 빈 값. 401 미인증."""
    _no_store(response)
    return await service.mine(user.id)


@router.patch("/me/prefs", response_model=UserPrefs, dependencies=[Depends(verify_csrf)])
async def patch_my_prefs(
    data: UserPrefsPatch,
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPrefsService = Depends(get_user_prefs_service),
) -> UserPrefs:
    """API-HD-121 보낸 칸만 바꾼다(source=device 는 서버 값 우선 합치기). 422 형식, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.patch(user.id, data)
