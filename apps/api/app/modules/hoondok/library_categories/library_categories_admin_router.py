"""서고 분류 admin 라우터 — /admin/hoondok/library-categories (API-HD-148~151).

main.py 관리자 블록에 `_ADMIN_GATE` 로 등록한다. 목록은 viewer 이상, 쓰기는 admin 이상(require_admin_role).
상태 변경은 라우터 레벨 verify_csrf, 변경마다 log_audit.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Response, status

from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    require_admin_role,
    verify_csrf,
)
from app.modules.admin.models import AdminRole
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_library_category_admin_service
from app.modules.hoondok.library_categories.library_categories_schemas import (
    LibraryCategoryAdminItem,
    LibraryCategoryAdminListResponse,
    LibraryCategoryCreate,
    LibraryCategoryUpdate,
)
from app.modules.hoondok.library_categories.library_categories_service import (
    LibraryCategoryAdminService,
)

library_categories_admin_router = APIRouter(
    prefix="/admin/hoondok/library-categories",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf)],
)


@library_categories_admin_router.get("", response_model=LibraryCategoryAdminListResponse)
async def list_library_categories(
    service: Annotated[LibraryCategoryAdminService, Depends(get_library_category_admin_service)],
    _: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.VIEWER))],
) -> LibraryCategoryAdminListResponse:
    """API-HD-148 분류 전부(숨김 포함, 순서 → 이름순)와 넣을 수 있는 시리즈. 403 역할 없음."""
    return await service.list()


@library_categories_admin_router.post("", response_model=LibraryCategoryAdminItem, status_code=status.HTTP_201_CREATED)
async def create_library_category(
    data: LibraryCategoryCreate,
    service: Annotated[LibraryCategoryAdminService, Depends(get_library_category_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))],
) -> LibraryCategoryAdminItem:
    """API-HD-149 분류 만들기 → 201(맨 뒤 순서). 409 같은 이름, 422 알 수 없는 시리즈, 403 viewer."""
    return await service.create(data, admin_service, current_admin["user_id"])


@library_categories_admin_router.patch("/{category_id}", response_model=LibraryCategoryAdminItem)
async def update_library_category(
    category_id: uuid.UUID,
    data: LibraryCategoryUpdate,
    service: Annotated[LibraryCategoryAdminService, Depends(get_library_category_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))],
) -> LibraryCategoryAdminItem:
    """API-HD-150 이름·보이기·순서·시리즈 바꾸기(보낸 필드만). 404 없음, 409 같은 이름, 422 알 수 없는 시리즈, 403 viewer."""
    return await service.update(category_id, data, admin_service, current_admin["user_id"])


@library_categories_admin_router.delete("/{category_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_library_category(
    category_id: uuid.UUID,
    service: Annotated[LibraryCategoryAdminService, Depends(get_library_category_admin_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))],
) -> Response:
    """API-HD-151 분류 지우기 → 204. 넣어 둔 시리즈는 분류 없음으로 돌아간다. 404 없음, 403 viewer."""
    await service.delete(category_id, admin_service, current_admin["user_id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
