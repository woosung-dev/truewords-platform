import uuid
from fastapi import APIRouter, Depends, Query, Request, Response
from sqlalchemy.ext.asyncio import AsyncSession
from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    require_admin_role,
)
from app.modules.admin.models import AdminRole
from app.modules.admin.service import AdminService
from app.modules.safety.middleware import extract_client_ip
from app.modules.safety.rate_limiter import RateLimiter
from .repository import InquiryRepository
from .service import (
    InquiryService,
    InquiryInput,
    InquiryPage,
    InquiryReceipt,
    InquiryDetail,
    InquiryUpdate,
)


def service(session: AsyncSession = Depends(get_async_session)) -> InquiryService:
    return InquiryService(InquiryRepository(session))


limiter = RateLimiter(max_requests=5, window_seconds=60)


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


@router.post("", status_code=201)
async def submit_inquiry(
    data: InquiryInput, svc: InquiryService = Depends(service)
) -> InquiryReceipt:
    return await svc.submit(data)


@admin_router.get("")
async def list_inquiries(
    offset: int = Query(0, ge=0), svc: InquiryService = Depends(service)
) -> InquiryPage:
    return await svc.page(offset)


@admin_router.get("/{key}")
async def get_inquiry(
    key: uuid.UUID, svc: InquiryService = Depends(service)
) -> InquiryDetail:
    return await svc.detail(key)


@admin_router.patch("/{key}", status_code=204)
async def update_inquiry(
    key: uuid.UUID,
    data: InquiryUpdate,
    svc: InquiryService = Depends(service),
    actor: AdminPrincipal = Depends(admin),
    audit: AdminService = Depends(get_admin_service),
) -> None:
    await svc.change(key, data, actor["user_id"], audit)


@admin_router.delete("/{key}", status_code=204)
async def delete_inquiry(
    key: uuid.UUID,
    svc: InquiryService = Depends(service),
    actor: AdminPrincipal = Depends(admin),
    audit: AdminService = Depends(get_admin_service),
) -> None:
    await svc.change(key, None, actor["user_id"], audit)
