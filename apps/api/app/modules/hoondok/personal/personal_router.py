"""맞춤 첫 말씀 답 라우터 — /hoondok/me/personal (API-HD-126~128). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다. 관리자 API 는 없다."""

from fastapi import APIRouter, Depends, Response

from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_user_personal_service
from app.modules.hoondok.personal.personal_schemas import PersonalAnswers, PersonalAnswersPut
from app.modules.hoondok.personal.personal_service import UserPersonalService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/personal", response_model=PersonalAnswers)
async def get_my_personal(
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPersonalService = Depends(get_user_personal_service),
) -> PersonalAnswers:
    """API-HD-126 내 맞춤 첫 말씀 답. 없으면 빈 값. 401 미인증."""
    _no_store(response)
    return await service.mine(user.id)


@router.put("/me/personal", response_model=PersonalAnswers, dependencies=[Depends(verify_csrf)])
async def put_my_personal(
    data: PersonalAnswersPut,
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPersonalService = Depends(get_user_personal_service),
) -> PersonalAnswers:
    """API-HD-127 답 전체를 바꾼다(source=device 는 계정에 답이 없을 때만 넣는다). 422 형식, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.put(user.id, data)


@router.delete("/me/personal", status_code=204, dependencies=[Depends(verify_csrf)])
async def delete_my_personal(
    response: Response,
    user: User = Depends(get_current_user),
    service: UserPersonalService = Depends(get_user_personal_service),
) -> None:
    """API-HD-128 내 답을 지운다. 없어도 204. 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.clear(user.id)
