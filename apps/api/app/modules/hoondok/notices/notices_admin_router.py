"""훈독 공지 admin 라우터 — /admin/hoondok/notice-categories · /admin/hoondok/notices (API-HD-080~082).

main.py 관리자 블록에 `_ADMIN_GATE` 로 등록한다. 상태 변경은 라우터 레벨 verify_csrf, 변경마다 log_audit.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, get_current_admin, verify_csrf
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_notice_admin_service
from app.modules.hoondok.notices.notices_schemas import (
    NoticeAdminCreate,
    NoticeAdminItem,
    NoticeAdminListResponse,
    NoticeAdminUpdate,
    NoticeCategoryAdminItem,
    NoticeCategoryAdminListResponse,
    NoticeCategoryCreate,
    NoticeCategoryUpdate,
    NoticeStatus,
)
from app.modules.hoondok.notices.notices_service import NoticeAdminService

notices_admin_router = APIRouter(
    prefix="/admin/hoondok",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf)],
)


# --- 분류 (API-HD-080) --------------------------------------------------------


@notices_admin_router.get("/notice-categories", response_model=NoticeCategoryAdminListResponse)
async def list_notice_categories(
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeCategoryAdminListResponse:
    """API-HD-080 분류 전체(순서 → 이름순)와 글 수."""
    return await service.list_categories()


@notices_admin_router.post(
    "/notice-categories", response_model=NoticeCategoryAdminItem, status_code=status.HTTP_201_CREATED
)
async def create_notice_category(
    data: NoticeCategoryCreate,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeCategoryAdminItem:
    """API-HD-080 분류 만들기 → 201. 맨 뒤 순서로 들어간다. 409 같은 이름."""
    return await service.create_category(data, admin_service, current_admin["user_id"])


@notices_admin_router.patch("/notice-categories/{category_id}", response_model=NoticeCategoryAdminItem)
async def update_notice_category(
    category_id: uuid.UUID,
    data: NoticeCategoryUpdate,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeCategoryAdminItem:
    """API-HD-080 이름·순서 바꾸기. 404 없음, 409 같은 이름."""
    return await service.update_category(category_id, data, admin_service, current_admin["user_id"])


@notices_admin_router.delete("/notice-categories/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notice_category(
    category_id: uuid.UUID,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> Response:
    """API-HD-080 분류 지우기 → 204. 그 분류의 글은 지우지 않고 '분류 없음'으로 남긴다."""
    await service.delete_category(category_id, admin_service, current_admin["user_id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


# --- 글 (API-HD-081·082) ------------------------------------------------------


@notices_admin_router.get("/notices", response_model=NoticeAdminListResponse)
async def list_admin_notices(
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    status_filter: Annotated[NoticeStatus | None, Query(alias="status")] = None,
    category: Annotated[uuid.UUID | None, Query()] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=200)] = 50,
) -> NoticeAdminListResponse:
    """API-HD-081 공지 목록(초안 포함, 최근 수정순)."""
    return await service.list(status_filter, category, page, page_size)


@notices_admin_router.post("/notices", response_model=NoticeAdminItem, status_code=status.HTTP_201_CREATED)
async def create_notice(
    data: NoticeAdminCreate,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeAdminItem:
    """API-HD-081 공지 쓰기 → 201(기본 초안). 422 없는 분류·빈 제목."""
    return await service.create(data, admin_service, current_admin["user_id"])


@notices_admin_router.get("/notices/{notice_id}", response_model=NoticeAdminItem)
async def get_admin_notice(
    notice_id: uuid.UUID,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeAdminItem:
    """API-HD-082 공지 1건(초안 포함). 404 없음."""
    return await service.get(notice_id)


@notices_admin_router.patch("/notices/{notice_id}", response_model=NoticeAdminItem)
async def update_notice(
    notice_id: uuid.UUID,
    data: NoticeAdminUpdate,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> NoticeAdminItem:
    """API-HD-082 고치기·게시·내리기·고정. 처음 게시할 때만 published_at 을 정한다."""
    return await service.update(notice_id, data, admin_service, current_admin["user_id"])


@notices_admin_router.delete("/notices/{notice_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_notice(
    notice_id: uuid.UUID,
    service: Annotated[NoticeAdminService, Depends(get_notice_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> Response:
    """API-HD-082 공지 지우기 → 204."""
    await service.delete(notice_id, admin_service, current_admin["user_id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
