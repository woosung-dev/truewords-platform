"""공식 정성 admin 라우터 — /admin/hoondok/official-jeongseongs (API-HD-129~131).

main.py 관리자 블록에 `_ADMIN_GATE` 로 등록한다. 목록은 viewer 이상, 쓰기는 admin 이상(require_admin_role).
상태 변경은 라우터 레벨 verify_csrf, 변경마다 log_audit.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, status

from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, require_admin_role, verify_csrf
from app.modules.admin.models import AdminRole
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_official_jeongseong_service
from app.modules.hoondok.official.official_schemas import (
    OfficialJeongseongAdminItem,
    OfficialJeongseongAdminListResponse,
    OfficialJeongseongCreate,
    OfficialJeongseongUpdate,
)
from app.modules.hoondok.official.official_service import OfficialJeongseongService

official_admin_router = APIRouter(
    prefix="/admin/hoondok/official-jeongseongs",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf)],
)


@official_admin_router.get("", response_model=OfficialJeongseongAdminListResponse)
async def list_official_jeongseongs(
    service: Annotated[OfficialJeongseongService, Depends(get_official_jeongseong_service)],
    _: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.VIEWER))],
) -> OfficialJeongseongAdminListResponse:
    """API-HD-129 공식 정성 전부(시작일 최근 순)와 상태·오늘 일차·함께한 사람 수. 403 역할 없음."""
    return await service.admin_list()


@official_admin_router.post("", response_model=OfficialJeongseongAdminItem, status_code=status.HTTP_201_CREATED)
async def create_official_jeongseong(
    data: OfficialJeongseongCreate,
    service: Annotated[OfficialJeongseongService, Depends(get_official_jeongseong_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))],
) -> OfficialJeongseongAdminItem:
    """API-HD-130 등록 → 201. 409 기간 겹침, 422 검증(지난 시작일·기간 1~365·https 링크), 403 viewer."""
    return await service.create(data, admin_service, current_admin["user_id"])


@official_admin_router.patch("/{official_id}", response_model=OfficialJeongseongAdminItem)
async def update_official_jeongseong(
    official_id: uuid.UUID,
    data: OfficialJeongseongUpdate,
    service: Annotated[OfficialJeongseongService, Depends(get_official_jeongseong_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))],
) -> OfficialJeongseongAdminItem:
    """API-HD-131 수정(보낸 필드만). 시작한 뒤 시작일·기간·공지 링크를 바꾸면 409, 기간 겹침 409, 404 없음, 403 viewer."""
    return await service.update(official_id, data, admin_service, current_admin["user_id"])
