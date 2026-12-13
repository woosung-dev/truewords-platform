"""책갈피 개인화 API — /hoondok/me/personalization, hoondok_token 필수 (API-HD-093)."""

from fastapi import APIRouter, Depends

from app.modules.hoondok.dependencies import get_personalization_service
from app.modules.hoondok.personal.personalization_schemas import PersonalizationInput, PersonalizationResponse
from app.modules.hoondok.personal.personalization_service import PersonalizationService
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


@router.get("/me/personalization", response_model=PersonalizationResponse)
async def get_personalization(
    user: User = Depends(get_current_user),
    service: PersonalizationService = Depends(get_personalization_service),
) -> PersonalizationResponse:
    """API-HD-093 관심 주제·요즘 마음. 고른 적이 없으면 빈 배열·updated_at=null. 401 미인증."""
    return await service.get(user.id)


@router.put(
    "/me/personalization",
    response_model=PersonalizationResponse,
    dependencies=[Depends(verify_csrf)],
)
async def put_personalization(
    data: PersonalizationInput,
    user: User = Depends(get_current_user),
    service: PersonalizationService = Depends(get_personalization_service),
) -> PersonalizationResponse:
    """API-HD-093 전체 교체. 422 모르는 id·마음 세 개 이상·모르는 필드, 403 CSRF, 401 미인증."""
    return await service.put(user.id, data)
