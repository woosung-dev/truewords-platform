"""읽음 표시 라우터 — /hoondok/me/read-ranges (API-HD-118·119). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다.

권 이름에 '/' 가 들어갈 수 있어 경로가 아니라 쿼리·본문으로 받는다. 관리자 API 는 없다.
"""

from fastapi import APIRouter, Depends, Query, Response

from app.core.common.body_limits import LARGE_JSON_BODY_LIMIT
from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_read_range_service
from app.modules.hoondok.read_ranges.read_ranges_schemas import (
    VOLUME_LENGTH_MAX,
    ReadRanges,
    ReadRangesInput,
    ReadRangesSaved,
)
from app.modules.hoondok.read_ranges.read_ranges_service import ReadRangeService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/read-ranges", response_model=ReadRanges)
async def get_my_read_ranges(
    response: Response,
    volume: str = Query(min_length=1, max_length=VOLUME_LENGTH_MAX),
    user: User = Depends(get_current_user),
    service: ReadRangeService = Depends(get_read_range_service),
) -> ReadRanges:
    """API-HD-118 이 권에서 끝까지 읽은 범위. 없으면 ranges=[]. 401 미인증."""
    _no_store(response)
    return await service.mine(user.id, volume)


@router.post(
    "/me/read-ranges",
    response_model=ReadRangesSaved,
    dependencies=[Depends(verify_csrf)],
    max_body_size=LARGE_JSON_BODY_LIMIT,
)
async def add_my_read_ranges(
    data: ReadRangesInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: ReadRangeService = Depends(get_read_range_service),
) -> ReadRangesSaved:
    """API-HD-119 읽은 범위 더하기. 서버 범위와 합쳐 보낸 권마다 돌려준다. 422 형식, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.add(user.id, data)
