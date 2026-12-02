"""관리자 AI 훈독 콘텐츠 생성·편집·공개와 오늘의 공개 콘텐츠 조회."""

import uuid
from typing import Literal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from fastapi.responses import FileResponse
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
    AiDailyImagePrompt,
    AiDailyImageUpdate,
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
from app.modules.hoondok.content_admin.ai_daily_service import MAX_IMAGE_BYTES, AiDailyService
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


def image_response(path, mime: str) -> FileResponse:
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/today", response_model=AiDailyToday)
async def ai_daily_today(response: Response, svc: AiDailyService = Depends(service)):
    """오늘(KST) 오픈일로 공개된 AI 훈독 콘텐츠. 없으면 404."""
    no_cache(response)
    return await svc.today()


@router.get("/{content_id}/images/{image_id}", response_class=FileResponse)
async def ai_daily_image(content_id: uuid.UUID, image_id: uuid.UUID, svc: AiDailyService = Depends(service)):
    """공개 중이고 오픈일(KST)이 지난 콘텐츠의 그림만 준다. 그 밖에는 404."""
    return image_response(*await svc.image_file(content_id, image_id))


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


@admin_router.get("/{content_id}/image-prompt", response_model=AiDailyImagePrompt)
async def admin_ai_daily_image_prompt(
    content_id: uuid.UUID,
    response: Response,
    kind: Literal["scene", "concept"] = "scene",
    style: Literal["watercolor", "soft_illust", "photo", "flat"] = "soft_illust",
    people: Literal["youth", "family", "all_ages", "none"] = "youth",
    heaven_parent: Literal["light", "human", "symbol"] = "light",
    ratio: Literal["16:9", "4:5", "1:1"] = "16:9",
    text_in_image: Literal["none", "short"] = "none",
    svc: AiDailyService = Depends(service),
):
    """관리자 AI(ChatGPT·Gemini 등)에 붙여넣을 그림 프롬프트와 추천 자리. 생성 전·실패 글은 409."""
    no_cache(response)
    return await svc.image_prompt(content_id, kind, style, people, heaven_parent, ratio, text_in_image)


@admin_router.post("/{content_id}/images", response_model=AiDailyResponse, status_code=201)
async def admin_ai_daily_image_upload(
    content_id: uuid.UUID,
    file: UploadFile = File(...),
    kind: Literal["scene", "concept"] = Form("scene"),
    placement: Literal["cover", "s1", "s2", "s3", "s4"] | None = Form(None),
    position: Literal["above", "below"] = Form("above"),
    caption: str | None = Form(None, max_length=120),
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    """그림 1장(PNG·JPEG·WebP, 10MB) 올리기. 자리를 안 주면 종류로 정한다(장면→표지, 개념→발견). 콘텐츠당 4장."""
    blob = await file.read(MAX_IMAGE_BYTES + 1)
    return await svc.upload_image(content_id, blob, kind, placement, position, caption, audit, admin["user_id"])


@admin_router.get("/{content_id}/images/{image_id}", response_class=FileResponse)
async def admin_ai_daily_image(content_id: uuid.UUID, image_id: uuid.UUID, svc: AiDailyService = Depends(service)):
    return image_response(*await svc.image_file(content_id, image_id, admin=True))


@admin_router.patch("/{content_id}/images/{image_id}", response_model=AiDailyResponse)
async def admin_ai_daily_image_update(
    content_id: uuid.UUID,
    image_id: uuid.UUID,
    data: AiDailyImageUpdate,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    """자리·글 위아래·설명·같은 자리 안 순서를 바꾼다."""
    return await svc.update_image(content_id, image_id, data, audit, admin["user_id"])


@admin_router.delete("/{content_id}/images/{image_id}", response_model=AiDailyResponse)
async def admin_ai_daily_image_delete(
    content_id: uuid.UUID,
    image_id: uuid.UUID,
    svc: AiDailyService = Depends(service),
    audit: AdminService = Depends(get_admin_service),
    admin: AdminPrincipal = Depends(get_current_admin),
):
    """그림 레코드와 파일을 함께 지운다."""
    return await svc.delete_image(content_id, image_id, audit, admin["user_id"])
