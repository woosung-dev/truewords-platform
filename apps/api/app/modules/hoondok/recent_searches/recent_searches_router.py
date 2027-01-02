"""최근 검색 라우터 — /hoondok/me/recent-searches (API-HD-122~125). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다.

검색어는 본문으로만 받는다(주소에 싣지 않는다 — 접근 로그). 한 개 지우기는 행 id 로 받는다. 관리자 API 는 없다.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_recent_search_service, no_store
from app.modules.hoondok.recent_searches.recent_searches_schemas import RecentSearches, RecentSearchesInput
from app.modules.hoondok.recent_searches.recent_searches_service import RecentSearchService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"], dependencies=[Depends(no_store)])


@router.get("/me/recent-searches", response_model=RecentSearches)
async def get_my_recent_searches(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[RecentSearchService, Depends(get_recent_search_service)],
) -> RecentSearches:
    """API-HD-122 내 최근 검색(최근 것이 앞, 10개까지). 401 미인증."""
    return await service.mine(user.id)


@router.post("/me/recent-searches", response_model=RecentSearches, dependencies=[Depends(verify_csrf)])
async def add_my_recent_searches(
    data: RecentSearchesInput,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[RecentSearchService, Depends(get_recent_search_service)],
) -> RecentSearches:
    """API-HD-123 검색어 더하기(같은 말은 맨 앞으로). 저장 뒤 목록을 돌려준다. 422 형식, 403 CSRF, 401 미인증."""
    return await service.add(user.id, data)


@router.delete(
    "/me/recent-searches/{search_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def delete_my_recent_search(
    search_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[RecentSearchService, Depends(get_recent_search_service)],
) -> None:
    """API-HD-124 한 개 지우기. 없거나 남의 것이면 404. 403 CSRF, 401 미인증."""
    await service.delete_one(user.id, search_id)


@router.delete("/me/recent-searches", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(verify_csrf)])
async def clear_my_recent_searches(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[RecentSearchService, Depends(get_recent_search_service)],
) -> None:
    """API-HD-125 모두 지우기. 403 CSRF, 401 미인증."""
    await service.clear(user.id)
