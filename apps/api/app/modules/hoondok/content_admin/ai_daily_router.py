"""관리자 AI 훈독 콘텐츠 생성·편집·편성과 오늘 편성된 콘텐츠 조회."""

import uuid
from datetime import date
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.body_limits import LARGE_JSON_BODY_LIMIT, UPLOAD_BODY_LIMIT
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    get_current_admin,
    verify_csrf,
)
from app.modules.admin.service import AdminService
from app.modules.admin.upload_route import AdminUploadRoute
from app.modules.hoondok.content_admin.ai_daily_repository import AiDailyRepository
from app.modules.hoondok.content_admin.ai_daily_schemas import (
    MAX_SCHEDULE_DAYS,
    MAX_SCHEDULE_SPAN,
    AiDailyBatchCheck,
    AiDailyBatchCreate,
    AiDailyBatchImport,
    AiDailyBatchImportCheck,
    AiDailyCreate,
    AiDailyExternalBatch,
    AiDailyImagePrompt,
    AiDailyImageUpdate,
    AiDailyImport,
    AiDailyImportCheck,
    AiDailyImportPreview,
    AiDailyListItem,
    AiDailyPreview,
    AiDailyPrompt,
    AiDailyPromptBatch,
    AiDailyResponse,
    AiDailyScheduleDay,
    AiDailyScheduleSet,
    AiDailyScheduleTopicSet,
    AiDailyTocItem,
    AiDailyToday,
    AiDailyUpdate,
)
from app.modules.hoondok.content_admin.ai_daily_service import AiDailyService
from app.modules.hoondok.media import MAX_IMAGE_BYTES
from app.modules.qdrant import get_raw_client

router = APIRouter(prefix="/hoondok/ai-daily", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/ai-daily",
    tags=["admin-hoondok"],
    route_class=AdminUploadRoute,
    dependencies=[Depends(get_current_admin), Depends(verify_csrf)],
    max_body_size=LARGE_JSON_BODY_LIMIT,
)


def service(session: Annotated[AsyncSession, Depends(get_async_session)]) -> AiDailyService:
    return AiDailyService(AiDailyRepository(session), get_raw_client())


def no_cache(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


def image_response(path, mime: str) -> FileResponse:
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.get("/today", response_model=AiDailyToday | None)
async def ai_daily_today(response: Response, svc: Annotated[AiDailyService, Depends(service)]):
    """오늘(KST) 편성된 AI 훈독 콘텐츠. 없으면 null — 홈이 매번 부르므로 쉬는 날을 오류(404)로 내지 않는다."""
    no_cache(response)
    return await svc.today()


@router.get("/{content_id}/images/{image_id}", response_class=FileResponse)
async def ai_daily_image(content_id: uuid.UUID, image_id: uuid.UUID, svc: Annotated[AiDailyService, Depends(service)]):
    """오늘(KST)이나 그 전에 편성된 콘텐츠의 그림만 준다. 그 밖에는 404."""
    return image_response(*await svc.image_file(content_id, image_id))


# 고정 경로(/toc·/preview·/prompt·/import·/schedule·/batch)를 /{content_id} 보다 먼저 선언한다.
@admin_router.get("/toc", response_model=list[AiDailyTocItem])
async def admin_ai_daily_toc(svc: Annotated[AiDailyService, Depends(service)]):
    """천성경 편·장·절 목록과 절마다 말씀 수."""
    return svc.toc_items()


@admin_router.get("/preview", response_model=AiDailyPreview)
async def admin_ai_daily_preview(
    response: Response,
    slug: Annotated[str, Query(min_length=1, max_length=100)],
    paragraph_from: Annotated[int, Query(alias="from", ge=1, le=999)],
    paragraph_to: Annotated[int, Query(alias="to", ge=1, le=999)],
    svc: Annotated[AiDailyService, Depends(service)],
):
    no_cache(response)
    return await svc.preview(slug, paragraph_from, paragraph_to)


@admin_router.get("/prompt", response_model=AiDailyPrompt)
async def admin_ai_daily_prompt(
    response: Response,
    slug: Annotated[str, Query(min_length=1, max_length=100)],
    paragraph_from: Annotated[int, Query(alias="from", ge=1, le=999)],
    paragraph_to: Annotated[int, Query(alias="to", ge=1, le=999)],
    svc: Annotated[AiDailyService, Depends(service)],
):
    """관리자 구독 AI(ChatGPT·Claude·Gemini 앱 등)에 붙여넣을 메타 프롬프트."""
    no_cache(response)
    return await svc.prompt(slug, paragraph_from, paragraph_to)


@admin_router.post("/import/check", response_model=AiDailyImportPreview)
async def admin_ai_daily_import_check(
    response: Response,
    data: AiDailyImportCheck,
    svc: Annotated[AiDailyService, Depends(service)],
):
    """외부 AI 결과(JSON)를 검증만 해 검토 폼에 채울 값을 돌려준다. 저장하지 않으며 형식이 틀리면 422."""
    no_cache(response)
    return await svc.check_external(data.slug, data.paragraph_from, data.paragraph_to, data.raw, data.strict)


@admin_router.post("/import", response_model=AiDailyResponse, status_code=201)
async def admin_ai_daily_import(
    data: AiDailyImport,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """검토를 마친 외부 AI 결과를 `ready` 행으로 저장한다. 편성은 따로 한다."""
    return await svc.import_external(
        data.slug, data.paragraph_from, data.paragraph_to, data.draft, data.source_label, audit, admin["user_id"]
    )


@admin_router.post("/prompt/batch", response_model=AiDailyPromptBatch)
async def admin_ai_daily_prompt_batch(
    response: Response, data: AiDailyExternalBatch, svc: Annotated[AiDailyService, Depends(service)]
):
    """여러 범위(최대 5개)를 한 번에 맡기는 프롬프트. 답은 범위 순서대로 담은 JSON 배열이다."""
    no_cache(response)
    return await svc.prompt_batch(data.items)


@admin_router.post("/import/batch/check", response_model=AiDailyBatchCheck)
async def admin_ai_daily_import_batch_check(
    response: Response, data: AiDailyBatchImportCheck, svc: Annotated[AiDailyService, Depends(service)]
):
    """배열을 항목마다 따로 검사한다. 배열 자체를 못 읽으면 422. 저장하지 않는다."""
    no_cache(response)
    return await svc.check_external_batch(data.items, data.raw, data.strict)


@admin_router.post("/import/batch", response_model=list[AiDailyResponse], status_code=201)
async def admin_ai_daily_import_batch(
    data: AiDailyBatchImport,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """검사를 통과한 항목만 보낸다. 원문을 하나라도 못 뽑으면 아무것도 저장하지 않는다(400, 몇 번째인지)."""
    return await svc.import_external_batch(data.items, audit, admin["user_id"])


@admin_router.post("/batch", response_model=list[AiDailyResponse], status_code=202)
async def admin_ai_daily_batch(
    data: AiDailyBatchCreate,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """여러 범위(최대 7개)를 한 번에 만든다. 하나라도 틀리면 아무것도 만들지 않는다. 생성은 한 건씩 차례로."""
    return await svc.create_batch(data.items, audit, admin["user_id"])


@admin_router.get("/schedule", response_model=list[AiDailyScheduleDay])
async def admin_ai_daily_schedule(
    response: Response,
    start: Annotated[date, Query()],
    end: Annotated[date, Query()],
    svc: Annotated[AiDailyService, Depends(service)],
):
    """편성된 날만 돌려준다(빈 날은 빠진다). 한 번에 62일까지(MAX_SCHEDULE_SPAN)."""
    no_cache(response)
    return await svc.schedule(start, end)


@admin_router.put("/schedule", response_model=list[AiDailyScheduleDay])
async def admin_ai_daily_schedule_set(
    data: AiDailyScheduleSet,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """같은 콘텐츠를 여러 날에 편성한다. 다른 글이 있던 날은 바꾼다. 지난 날은 409, 오늘은 된다."""
    return await svc.set_schedule(data.days, data.content_id, audit, admin["user_id"])


@admin_router.put("/schedule/topic", response_model=list[AiDailyScheduleDay])
async def admin_ai_daily_schedule_topic(
    data: AiDailyScheduleTopicSet,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """API-HD-139 편성된 날들의 주제(책갈피 주제 태그 하나)를 정하거나 비운다. 지난 날·편성 안 된 날은 409."""
    return await svc.set_schedule_topic(data.days, data.topic, audit, admin["user_id"])


@admin_router.delete("/schedule", status_code=204)
async def admin_ai_daily_schedule_clear(
    days: Annotated[list[date], Query(min_length=1, max_length=MAX_SCHEDULE_DAYS)],
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """편성을 뺀다(?days=2026-12-10&days=2026-12-11). 지난 날은 409."""
    await svc.clear_schedule(days, audit, admin["user_id"])
    return Response(status_code=204)


@admin_router.get("/schedule/fill-suggestions", response_model=list[AiDailyScheduleDay])
async def admin_ai_daily_fill_suggestions(
    response: Response,
    svc: Annotated[AiDailyService, Depends(service)],
    days: Annotated[int, Query(ge=1, le=MAX_SCHEDULE_SPAN)] = 14,
):
    """오늘부터 days 일 중 빈 날을 채울 후보. 저장하지 않는다 — 관리자가 확인한 뒤 PUT 으로 편성한다."""
    no_cache(response)
    return await svc.fill_suggestions(days)


@admin_router.get("", response_model=list[AiDailyListItem])
async def admin_ai_daily_list(response: Response, svc: Annotated[AiDailyService, Depends(service)]):
    no_cache(response)
    return await svc.items()


@admin_router.post("", response_model=AiDailyResponse, status_code=202)
async def admin_ai_daily_create(
    data: AiDailyCreate,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """원문을 뽑아 `generating` 행을 만들고 바로 돌려준다. 생성은 백그라운드에서 이어진다."""
    return await svc.create(data.slug, data.paragraph_from, data.paragraph_to, audit, admin["user_id"])


@admin_router.get("/{content_id}", response_model=AiDailyResponse)
async def admin_ai_daily_detail(
    content_id: uuid.UUID, response: Response, svc: Annotated[AiDailyService, Depends(service)]
):
    no_cache(response)
    return await svc.detail(content_id)


@admin_router.patch("/{content_id}", response_model=AiDailyResponse)
async def admin_ai_daily_update(
    content_id: uuid.UUID,
    data: AiDailyUpdate,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    return await svc.update(content_id, data.version, data.draft, audit, admin["user_id"])


@admin_router.post("/{content_id}/regenerate", response_model=AiDailyResponse, status_code=202)
async def admin_ai_daily_regenerate(
    content_id: uuid.UUID,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    return await svc.regenerate(content_id, audit, admin["user_id"])


@admin_router.delete("/{content_id}", status_code=204)
async def admin_ai_daily_delete(
    content_id: uuid.UUID,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    await svc.delete(content_id, audit, admin["user_id"])
    return Response(status_code=204)


@admin_router.get("/{content_id}/image-prompt", response_model=AiDailyImagePrompt)
async def admin_ai_daily_image_prompt(
    content_id: uuid.UUID,
    response: Response,
    svc: Annotated[AiDailyService, Depends(service)],
    kind: Literal["scene", "concept"] = "scene",
    style: Literal["watercolor", "soft_illust", "photo", "flat"] = "soft_illust",
    people: Literal["youth", "family", "all_ages", "none"] = "youth",
    heaven_parent: Literal["light", "human", "symbol"] = "light",
    ratio: Literal["16:9", "4:5", "1:1"] = "16:9",
    text_in_image: Literal["none", "short"] = "none",
):
    """관리자 AI(ChatGPT·Gemini 등)에 붙여넣을 그림 프롬프트와 추천 자리. 생성 전·실패 글은 409."""
    no_cache(response)
    return await svc.image_prompt(content_id, kind, style, people, heaven_parent, ratio, text_in_image)


@admin_router.post(
    "/{content_id}/images", response_model=AiDailyResponse, status_code=201, max_body_size=UPLOAD_BODY_LIMIT
)
async def admin_ai_daily_image_upload(
    content_id: uuid.UUID,
    file: Annotated[UploadFile, File()],
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    kind: Annotated[Literal["scene", "concept"], Form()] = "scene",
    placement: Annotated[Literal["s2", "s3"] | None, Form()] = None,
    caption: Annotated[str | None, Form(max_length=120)] = None,
):
    """그림 1장(PNG·JPEG·WebP, 10MB) 올리기. 자리를 안 주면 종류로 정한다(개념→발견, 장면→적용). 콘텐츠당 4장."""
    blob = await file.read(MAX_IMAGE_BYTES + 1)
    return await svc.upload_image(content_id, blob, kind, placement, caption, audit, admin["user_id"])


@admin_router.get("/{content_id}/images/{image_id}", response_class=FileResponse)
async def admin_ai_daily_image(
    content_id: uuid.UUID, image_id: uuid.UUID, svc: Annotated[AiDailyService, Depends(service)]
):
    return image_response(*await svc.image_file(content_id, image_id, admin=True))


@admin_router.patch("/{content_id}/images/{image_id}", response_model=AiDailyResponse)
async def admin_ai_daily_image_update(
    content_id: uuid.UUID,
    image_id: uuid.UUID,
    data: AiDailyImageUpdate,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """자리(발견·적용)·설명·같은 자리 안 순서를 바꾼다."""
    return await svc.update_image(content_id, image_id, data, audit, admin["user_id"])


@admin_router.delete("/{content_id}/images/{image_id}", response_model=AiDailyResponse)
async def admin_ai_daily_image_delete(
    content_id: uuid.UUID,
    image_id: uuid.UUID,
    svc: Annotated[AiDailyService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """그림 레코드와 파일을 함께 지운다."""
    return await svc.delete_image(content_id, image_id, audit, admin["user_id"])
