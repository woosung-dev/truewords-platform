"""이번 주 책갈피 API (API-HD-134~137·156, DEC-PWA-035). 모두 hoondok_token, 쓰기는 CSRF 헤더를 요구한다."""

from datetime import date
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.modules.hoondok.dependencies import get_weekly_bookmark_service
from app.modules.hoondok.weekly.weekly_schemas import (
    WeeklyBookmarkHistory,
    WeeklyBookmarkPick,
    WeeklyBookmarkResponse,
)
from app.modules.hoondok.weekly.weekly_service import WeeklyBookmarkService
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok/me", tags=["hoondok"])


@router.get("/weekly-bookmark", response_model=WeeklyBookmarkResponse)
async def get_weekly_bookmark(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[WeeklyBookmarkService, Depends(get_weekly_bookmark_service)],
) -> WeeklyBookmarkResponse:
    """API-HD-134 이번 주·지난주 책갈피(카드·이유 종류·엮인 줄·별 켠 날·꽂음 여부). 401 미인증."""
    return await service.get(user.id)


@router.put(
    "/weekly-bookmark",
    response_model=WeeklyBookmarkResponse,
    dependencies=[Depends(verify_csrf)],
)
async def put_weekly_bookmark(
    data: WeeklyBookmarkPick,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[WeeklyBookmarkService, Depends(get_weekly_bookmark_service)],
) -> WeeklyBookmarkResponse:
    """API-HD-135 이번 주 카드 넣기(없을 때만, 멱등). 404 비공개 카드, 422 이유 값, 403 CSRF, 401 미인증."""
    return await service.pick(user.id, data)


@router.post(
    "/weekly-bookmark/pin",
    response_model=WeeklyBookmarkResponse,
    dependencies=[Depends(verify_csrf)],
)
async def pin_weekly_bookmark(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[WeeklyBookmarkService, Depends(get_weekly_bookmark_service)],
) -> WeeklyBookmarkResponse:
    """API-HD-136 지난주 책갈피를 정원에 꽂아 두기(멱등). 404 지난주 책갈피 없음, 403 CSRF, 401 미인증."""
    return await service.pin(user.id)


@router.post(
    "/weekly-bookmark/open",
    response_model=WeeklyBookmarkResponse,
    dependencies=[Depends(verify_csrf)],
)
async def open_weekly_bookmark(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[WeeklyBookmarkService, Depends(get_weekly_bookmark_service)],
) -> WeeklyBookmarkResponse:
    """API-HD-156 이번 주 봉투를 열었다고 남기기(멱등). 404 이번 주 책갈피 없음, 403 CSRF, 401 미인증."""
    return await service.open(user.id)


@router.get("/weekly-bookmarks", response_model=WeeklyBookmarkHistory)
async def list_weekly_bookmarks(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[WeeklyBookmarkService, Depends(get_weekly_bookmark_service)],
    before: Annotated[date | None, Query(description="이 주(week_start) 미만부터")] = None,
    limit: Annotated[int, Query(ge=1, le=30)] = 10,
) -> WeeklyBookmarkHistory:
    """API-HD-137 꽂아 둔 지난 주들(정원), 최근 주부터. 401 미인증."""
    return await service.history(user.id, before, limit)
