"""화면 설정 라우터 — /hoondok/me/prefs (API-HD-120·121). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다. 관리자 API 는 없다."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response

from app.core.common.body_limits import LARGE_JSON_BODY_LIMIT
from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_user_prefs_service
from app.modules.hoondok.user_prefs.card_photos import CardPhoto, CardPhotoInput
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
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[UserPrefsService, Depends(get_user_prefs_service)],
) -> UserPrefs:
    """API-HD-120 내 화면 설정. 저장한 적이 없으면 빈 값. 401 미인증."""
    _no_store(response)
    return await service.mine(user.id)


@router.patch("/me/prefs", response_model=UserPrefs, dependencies=[Depends(verify_csrf)])
async def patch_my_prefs(
    data: UserPrefsPatch,
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[UserPrefsService, Depends(get_user_prefs_service)],
) -> UserPrefs:
    """API-HD-121 보낸 칸만 바꾼다(source=device 는 서버 값 우선 합치기). 422 형식, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.patch(user.id, data)


@router.get("/me/card-photos")
async def my_card_photos(
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[UserPrefsService, Depends(get_user_prefs_service)],
) -> list[CardPhoto]:
    _no_store(response)
    return await service.photos(user.id)


@router.post(
    "/me/card-photos",
    dependencies=[Depends(verify_csrf)],
    status_code=201,
    max_body_size=LARGE_JSON_BODY_LIMIT,
)
async def add_card_photo(
    data: CardPhotoInput,
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[UserPrefsService, Depends(get_user_prefs_service)],
) -> CardPhoto:
    _no_store(response)
    return await service.add_photo(user.id, data)


@router.delete("/me/card-photos/{photo_id}", dependencies=[Depends(verify_csrf)], status_code=204)
async def delete_card_photo(
    photo_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[UserPrefsService, Depends(get_user_prefs_service)],
) -> None:
    await service.delete_photo(user.id, photo_id)
