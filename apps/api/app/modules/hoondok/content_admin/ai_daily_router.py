"""관리자 AI 훈독 콘텐츠 생성·편집·공개와 오늘의 공개 콘텐츠 조회."""

import uuid

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    get_current_admin,
    verify_csrf,
)
from app.modules.admin.service import AdminService
from app.modules.hoondok.content_admin.ai_daily_repository import AiDailyRepository
from app.modules.hoondok.content_admin.ai_daily_schemas import (
    AiDailyCreate,
    AiDailyImport,
    AiDailyImportCheck,
    AiDailyImportPreview,
    AiDailyListItem,
    AiDailyPreview,
    AiDailyPrompt,
    AiDailyPublish,
    AiDailyResponse,
    AiDailyTocItem,
    AiDailyToday,
    AiDailyUpdate,
)
from app.modules.hoondok.content_admin.ai_daily_service import AiDailyService
from app.modules.qdrant import get_raw_client

router = APIRouter(prefix="/hoondok/ai-daily", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/ai-daily",
    tags=["admin-hoondok"],
    dependencies=[Depends(get_current_admin), Depends(verify_csrf)],
)


def service(session: AsyncSession = Depends(get_async_session)) -> AiDailyService:
    return AiDailyService(AiDailyRepository(session), get_raw_client())


def no_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/today", response_model=AiDailyToday)
async def ai_daily_today(response: Response, svc: AiDailyService = Depends(service)):
    """오늘(KST) 오픈일로 공개된 AI 훈독 콘텐츠. 없으면 404."""
    no_cache(response)
    return await svc.today()


# 고정 경로(/toc·/preview·/prompt·/import)를 /{content_id} 보다 먼저 선언한다.
@admin_router.get("/toc", response_model=list[AiDailyTocItem])
async def admin_ai_daily_toc(svc: AiDailyService = Depends(service)):
    """천성경 편·장·절 목록과 절마다 말씀 수."""
    return svc.toc_items()


@admin_router.get("/preview", response_model=AiDailyPreview)
async def admin_ai_daily_preview(
    response: Response,
    slug: str = Query(min_length=1, max_length=100),
    paragraph_from: int = Query(alias="from", ge=1, le=999),
    paragraph_to: int = Query(alias="to", ge=1, le=999),
    svc: AiDailyService = Depends(service),
):
    no_cache(response)
    return await svc.preview(slug, paragraph_from, paragraph_to)


@admin_router.get("/prompt", response_model=AiDailyPrompt)
async def admin_ai_daily_prompt(
    response: Response,
    slug: str = Query(min_length=1, max_length=100),
    paragraph_from: int = Query(alias="from", ge=1, le=999),
    paragraph_to: int = Query(alias="to", ge=1, le=999),
    svc: AiDailyService = Depends(service),
):
    """관리자 구독 AI(ChatGPT·Claude·Gemini 앱 등)에 붙여넣을 메타 프롬프트."""
    no_cache(response)
    return await svc.prompt(slug, paragraph_from, paragraph_to)


@admin_router.post("/import/check", response_model=AiDailyImportPreview)
async def admin_ai_daily_import_check(
    response: Response,
    data: AiDailyImportCheck,
    svc: AiDailyService = Depends(service),
):
    """외부 AI 결과(JSON)를 검증만 해 검토 폼에 채울 값을 돌려준다. 저장하지 않으며 형식이 틀리면 422."""
    no_cache(response)
    return await svc.check_external(data.slug, data.paragraph_from, data.paragraph_to, data.raw, data.strict)


@admin_router.post("/import", response_model=AiDailyResponse, status_code=201)
async def admin_ai_daily_import(
    data: AiDailyImport,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    """검토를 마친 외부 AI 결과를 `ready`·미공개 행으로 저장한다."""
    return await svc.import_external(
        data.slug, data.paragraph_from, data.paragraph_to, data.draft, data.source_label, audit, admin["user_id"]
    )


@admin_router.get("", response_model=list[AiDailyListItem])
async def admin_ai_daily_list(response: Response, svc: AiDailyService = Depends(service)):
    no_cache(response)
    return await svc.items()


@admin_router.post("", response_model=AiDailyResponse, status_code=202)
async def admin_ai_daily_create(
    data: AiDailyCreate,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    """원문을 뽑아 `generating` 행을 만들고 바로 돌려준다. 생성은 백그라운드에서 이어진다."""
    return await svc.create(data.slug, data.paragraph_from, data.paragraph_to, audit, admin["user_id"])


@admin_router.get("/{content_id}", response_model=AiDailyResponse)
async def admin_ai_daily_detail(
    content_id: uuid.UUID, response: Response, svc: AiDailyService = Depends(service)
):
    no_cache(response)
    return await svc.detail(content_id)


@admin_router.patch("/{content_id}", response_model=AiDailyResponse)
async def admin_ai_daily_update(
    content_id: uuid.UUID,
    data: AiDailyUpdate,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    return await svc.update(content_id, data.version, data.draft, audit, admin["user_id"])


@admin_router.post("/{content_id}/regenerate", response_model=AiDailyResponse, status_code=202)
async def admin_ai_daily_regenerate(
    content_id: uuid.UUID,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    return await svc.regenerate(content_id, audit, admin["user_id"])


@admin_router.post("/{content_id}/publish", response_model=AiDailyResponse)
async def admin_ai_daily_publish(
    content_id: uuid.UUID,
    data: AiDailyPublish,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    return await svc.publish(content_id, data.open_date, audit, admin["user_id"])


@admin_router.post("/{content_id}/unpublish", response_model=AiDailyResponse)
async def admin_ai_daily_unpublish(
    content_id: uuid.UUID,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    return await svc.unpublish(content_id, audit, admin["user_id"])


@admin_router.delete("/{content_id}", status_code=204)
async def admin_ai_daily_delete(
    content_id: uuid.UUID,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    await svc.delete(content_id, audit, admin["user_id"])
    return Response(status_code=204)
