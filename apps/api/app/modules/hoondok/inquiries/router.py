import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.body_limits import LARGE_JSON_BODY_LIMIT
from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    require_admin_role,
)
from app.modules.admin.models import AdminRole
from app.modules.admin.service import AdminService
from app.modules.safety.exceptions import RateLimitExceededError
from app.modules.safety.middleware import extract_client_ip
from app.modules.safety.rate_limiter import RateLimiter

from .repository import InquiryRepository
from .service import (
    PHOTO_REFUSED,
    InquiryDetail,
    InquiryInput,
    InquiryPage,
    InquiryReceipt,
    InquiryService,
    InquiryUpdate,
)


def service(session: Annotated[AsyncSession, Depends(get_async_session)]) -> InquiryService:
    return InquiryService(InquiryRepository(session))


limiter = RateLimiter(max_requests=5, window_seconds=60)
# 사진 보관 한도는 모두가 나눠 쓴다 — 한 주소가 혼자 다 쓰지 못하게 하루 30장까지만 받는다(교회 Wi-Fi 는 여럿이 한 주소를 쓴다)
photo_limiter = RateLimiter(max_requests=30, window_seconds=86400)


async def limit(request: Request) -> None:
    limiter.check(extract_client_ip(request))


def no_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


admin = require_admin_role(AdminRole.ADMIN)
router = APIRouter(
    prefix="/hoondok/inquiries",
    tags=["hoondok"],
    dependencies=[Depends(verify_csrf), Depends(limit)],
)
admin_router = APIRouter(
    prefix="/admin/hoondok/inquiries",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf), Depends(admin), Depends(no_cache)],
)


@router.post("", status_code=201, max_body_size=LARGE_JSON_BODY_LIMIT)
async def submit_inquiry(
    data: InquiryInput, request: Request, svc: Annotated[InquiryService, Depends(service)]
) -> InquiryReceipt:
    if data.image is not None:
        try:
            photo_limiter.check(extract_client_ip(request))
        except RateLimitExceededError as exc:
            # 보관 한도와 같은 응답 — 화면이 "사진을 빼고 보내 주세요"로 안내한다
            raise HTTPException(503, PHOTO_REFUSED) from exc
    return await svc.submit(data)


@admin_router.get("")
async def list_inquiries(
    svc: Annotated[InquiryService, Depends(service)],
    offset: Annotated[int, Query(ge=0)] = 0,
) -> InquiryPage:
    return await svc.page(offset)


@admin_router.get("/{key}")
async def get_inquiry(key: uuid.UUID, svc: Annotated[InquiryService, Depends(service)]) -> InquiryDetail:
    return await svc.detail(key)


@admin_router.patch("/{key}", status_code=204)
async def update_inquiry(
    key: uuid.UUID,
    data: InquiryUpdate,
    svc: Annotated[InquiryService, Depends(service)],
    actor: Annotated[AdminPrincipal, Depends(admin)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
) -> None:
    await svc.change(key, data, actor["user_id"], audit)


@admin_router.delete("/{key}", status_code=204)
async def delete_inquiry(
    key: uuid.UUID,
    svc: Annotated[InquiryService, Depends(service)],
    actor: Annotated[AdminPrincipal, Depends(admin)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
) -> None:
    await svc.change(key, None, actor["user_id"], audit)
