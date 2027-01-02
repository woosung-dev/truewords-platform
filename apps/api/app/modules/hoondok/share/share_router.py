"""훈독 나눔 라우터 — /hoondok/meditate/shares · /hoondok/me/meditate/share (API-HD-087·088),
관리자 /admin/hoondok/meditate-shares (API-HD-089·090). 사용자 쓰기·관리자 변경은 CSRF 헤더가 필요하다."""

import uuid
from datetime import date, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, get_current_admin
from app.modules.admin.service import AdminService
from app.modules.hoondok.share.share_repository import MeditationShareRepository
from app.modules.hoondok.share.share_schemas import (
    MeditationShareAdminItem,
    MeditationShareAdminList,
    MeditationShareAdminUpdate,
    MeditationShareFeed,
    MeditationShareInput,
    MyMeditationShare,
    ShareStatus,
)
from app.modules.hoondok.share.share_service import MeditationShareService
from app.modules.identity.dependencies import get_current_user, get_optional_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/meditate-shares", tags=["admin-hoondok"], dependencies=[Depends(verify_csrf)]
)


async def get_share_service(session: Annotated[AsyncSession, Depends(get_async_session)]) -> MeditationShareService:
    return MeditationShareService(MeditationShareRepository(session))


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/meditate/shares", response_model=MeditationShareFeed)
async def list_meditation_shares(
    response: Response,
    user: Annotated[User | None, Depends(get_optional_user)],
    service: Annotated[MeditationShareService, Depends(get_share_service)],
    before: Annotated[datetime | None, Query()] = None,
) -> MeditationShareFeed:
    """API-HD-087 오늘 훈독 나눔(최신순 20개씩). 오늘 네 단계 훈독을 마친 로그인 사용자에게만 글이 열린다."""
    _no_store(response)
    return await service.feed(user, before)


@router.get("/me/meditate/share", response_model=MyMeditationShare)
async def get_my_meditation_share(
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MeditationShareService, Depends(get_share_service)],
) -> MyMeditationShare:
    """API-HD-088 오늘 내 나눔."""
    _no_store(response)
    return await service.mine(user)


@router.put("/me/meditate/share", response_model=MyMeditationShare, dependencies=[Depends(verify_csrf)])
async def put_my_meditation_share(
    data: MeditationShareInput,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MeditationShareService, Depends(get_share_service)],
) -> MyMeditationShare:
    """API-HD-088 나누기(다시 나누면 덮어쓴다). 409 오늘 편성분이 아님 · 오늘 마친 기록이 없음."""
    return await service.share(user, data)


@router.delete("/me/meditate/share", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(verify_csrf)])
async def delete_my_meditation_share(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MeditationShareService, Depends(get_share_service)],
) -> Response:
    """API-HD-088 나눔 내리기 → 204(없어도 204)."""
    await service.unshare(user)
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@admin_router.get("", response_model=MeditationShareAdminList)
async def admin_list_meditation_shares(
    service: Annotated[MeditationShareService, Depends(get_share_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    day: Annotated[date | None, Query(alias="date")] = None,
    status_filter: Annotated[ShareStatus | None, Query(alias="status")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
) -> MeditationShareAdminList:
    """API-HD-089 나눔 목록(숨김 포함, 최신순). 익명으로 나눈 글도 표시 이름이 보인다."""
    return await service.admin_list(day, status_filter, page, page_size)


@admin_router.patch("/{share_id}", response_model=MeditationShareAdminItem)
async def admin_update_meditation_share(
    share_id: uuid.UUID,
    data: MeditationShareAdminUpdate,
    service: Annotated[MeditationShareService, Depends(get_share_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> MeditationShareAdminItem:
    """API-HD-090 숨기기·다시 보이기."""
    return await service.admin_set_status(share_id, data.status, admin_service, current_admin["user_id"])
