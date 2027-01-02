"""공식 정성 사용자 라우터 — API-HD-132 공개 조회, API-HD-133 함께하기, API-HD-138 그만하기."""

from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.modules.hoondok.dependencies import get_jeongseong_service, get_official_jeongseong_service
from app.modules.hoondok.official.official_schemas import OfficialJeongseongCurrentResponse, OfficialJeongseongJoin
from app.modules.hoondok.official.official_service import OfficialJeongseongService
from app.modules.hoondok.practice.schemas import JeongseongOfficialPeriod
from app.modules.hoondok.practice.service import JeongseongService
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

official_router = APIRouter(prefix="/hoondok", tags=["hoondok"])


@official_router.get("/official-jeongseong", response_model=OfficialJeongseongCurrentResponse)
async def get_official_jeongseong(
    service: Annotated[OfficialJeongseongService, Depends(get_official_jeongseong_service)],
) -> OfficialJeongseongCurrentResponse:
    """API-HD-132 지금 공식 정성(진행 중, 없으면 가장 가까운 예정)과 익명 참여 수(10명 미만 null). 인증 없음, 항상 200."""
    return await service.current()


@official_router.post(
    "/me/official-jeongseong",
    response_model=JeongseongOfficialPeriod,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def join_official_jeongseong(
    data: OfficialJeongseongJoin,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[OfficialJeongseongService, Depends(get_official_jeongseong_service)],
) -> JeongseongOfficialPeriod:
    """API-HD-133 함께하기. 이미 함께하면 그 참여를 그대로. 404 없음, 409 지금 공식 정성이 아님, 403 CSRF, 401 미인증."""
    return await service.join(user.id, data.official_id)


@official_router.delete(
    "/me/official-jeongseong", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(verify_csrf)]
)
async def leave_official_jeongseong(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongService, Depends(get_jeongseong_service)],
) -> None:
    """API-HD-138 공식 정성 그만하기(abandoned). 404 함께하지 않음, 403 CSRF, 401 미인증."""
    await service.leave_official(user.id)
