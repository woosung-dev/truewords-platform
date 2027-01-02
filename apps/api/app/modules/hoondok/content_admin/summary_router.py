"""원문 기반 AI 요약 조회 및 관리자 편집."""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Query, Response, UploadFile
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.body_limits import LARGE_JSON_BODY_LIMIT, UPLOAD_BODY_LIMIT
from app.core.common.database import get_async_session
from app.core.config import settings
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    get_current_admin,
    verify_csrf,
)
from app.modules.admin.service import AdminService
from app.modules.admin.upload_route import AdminUploadRoute
from app.modules.hoondok.content_admin.source_repository import SourceRepository
from app.modules.hoondok.content_admin.source_service import SourceService
from app.modules.hoondok.content_admin.summary_external_service import (
    SummaryExternalService,
)
from app.modules.hoondok.content_admin.summary_repository import SummaryRepository
from app.modules.hoondok.content_admin.summary_schemas import (
    SummaryActionInput,
    SummaryAdminResponse,
    SummaryDetail,
    SummaryEvidenceSource,
    SummaryExternalCheckInput,
    SummaryExternalImportInput,
    SummaryExternalPrompt,
    SummaryExternalPromptInput,
    SummaryExternalResult,
    SummaryInput,
    SummaryListItem,
    SummaryMediaResponse,
    SummaryTocItem,
    SummaryUpdate,
    SummaryWork,
)
from app.modules.hoondok.content_admin.summary_service import SummaryService
from app.modules.qdrant import get_raw_client

router = APIRouter(prefix="/hoondok/ai-summaries", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/ai-summaries",
    tags=["admin-hoondok"],
    route_class=AdminUploadRoute,
    dependencies=[Depends(get_current_admin), Depends(verify_csrf)],
    max_body_size=LARGE_JSON_BODY_LIMIT,
)


def service(session: Annotated[AsyncSession, Depends(get_async_session)]):
    client = get_raw_client()
    sources = SourceService(SourceRepository(session), client, settings.collection_name)
    return SummaryService(SummaryRepository(session), settings.hoondok_summary_media_dir, client, sources)


def external_service(svc: Annotated[SummaryService, Depends(service)]):
    return SummaryExternalService(svc, svc.source_client)


def no_cache(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


@router.get("", response_model=list[SummaryListItem])
async def list_summaries(
    response: Response,
    svc: Annotated[SummaryService, Depends(service)],
    volume: str | None = None,
):
    no_cache(response)
    return await svc.list_public(volume=volume)


@router.get("/{unit_id}", response_model=SummaryDetail)
async def summary_detail(unit_id: uuid.UUID, response: Response, svc: Annotated[SummaryService, Depends(service)]):
    no_cache(response)
    return await svc.detail(unit_id)


@router.get("/{unit_id}/evidence/{index}", response_model=SummaryEvidenceSource)
async def summary_evidence_source(
    unit_id: uuid.UUID,
    index: int,
    response: Response,
    svc: Annotated[SummaryService, Depends(service)],
):
    """근거(0부터 순번) 한 건의 원문 미리보기 — 요약 화면을 떠나지 않고 근거를 확인한다."""
    no_cache(response)
    return await svc.evidence_source(unit_id, index)


@router.get("/{unit_id}/media/{asset_id}")
async def summary_media(unit_id: uuid.UUID, asset_id: uuid.UUID, svc: Annotated[SummaryService, Depends(service)]):
    path, mime = await svc.media(unit_id, asset_id)
    return FileResponse(
        path,
        media_type=mime,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )


@admin_router.get("/toc", response_model=list[SummaryTocItem])
async def admin_toc(
    response: Response,
    svc: Annotated[SummaryService, Depends(service)],
    work: SummaryWork = "cheonseong",
    status: Literal["none", "draft", "review", "published", "withdrawn"] | None = None,
    pyeon: Annotated[int | None, Query(ge=1, le=13)] = None,
):
    """경전 목차 발행 관리 목록 — 천성경 199절, 평화경 182 연설문·장, 참부모경 184절, 창조원리 6절. 상태·편으로 거른다."""
    no_cache(response)
    return await svc.admin_toc(status, pyeon, work)


@admin_router.post("/external/prompt", response_model=SummaryExternalPrompt)
async def admin_external_prompt(
    response: Response,
    data: SummaryExternalPromptInput,
    ext: Annotated[SummaryExternalService, Depends(external_service)],
):
    """외부 AI(Claude 등)에 붙여넣을 프롬프트 — 작성 규칙 + 단위별 원문 전문 + 출력 JSON 형식. 저장하지 않는다."""
    no_cache(response)
    return await ext.prompt(data.slugs)


@admin_router.post("/external/check", response_model=SummaryExternalResult)
async def admin_external_check(
    response: Response,
    data: SummaryExternalCheckInput,
    ext: Annotated[SummaryExternalService, Depends(external_service)],
):
    """외부 AI 답(JSON 객체 또는 배열)을 건별로 검사한다. JSON 자체를 못 읽으면 422. 저장하지 않는다."""
    no_cache(response)
    result, _ = await ext.check(data.raw, data.strict)
    return result


@admin_router.post("/external/import", response_model=SummaryExternalResult)
async def admin_external_import(
    data: SummaryExternalImportInput,
    ext: Annotated[SummaryExternalService, Depends(external_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """다시 검사해 통과한 건만 초안으로 저장한다. 이미 있는 단위는 작업본만 덮어쓴다(공개본 유지, versions 확인)."""
    return await ext.import_(data.raw, data.strict, data.source_label, data.versions, audit, admin["user_id"])


@admin_router.get("/{unit_id}", response_model=SummaryAdminResponse)
async def admin_summary_detail(
    unit_id: uuid.UUID, response: Response, svc: Annotated[SummaryService, Depends(service)]
):
    no_cache(response)
    return await svc.admin_item(await svc.unit(unit_id))


@admin_router.post("", response_model=SummaryAdminResponse, status_code=201)
async def create_summary(
    data: SummaryInput,
    svc: Annotated[SummaryService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    return await svc.create(data, audit, admin["user_id"])


@admin_router.put("/{unit_id}", response_model=SummaryAdminResponse)
async def update_summary(
    unit_id: uuid.UUID,
    data: SummaryUpdate,
    svc: Annotated[SummaryService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    return await svc.update(unit_id, data, audit, admin["user_id"])


@admin_router.delete("/{unit_id}", status_code=204)
async def delete_summary(
    unit_id: uuid.UUID,
    version: Annotated[int, Query(ge=1)],
    svc: Annotated[SummaryService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """요약 단위 삭제. 공개 중이면 409(먼저 내림). 그림 파일도 지운다."""
    await svc.delete(unit_id, version, audit, admin["user_id"])
    return Response(status_code=204)


@admin_router.post("/{unit_id}/actions", response_model=SummaryAdminResponse)
async def summary_action(
    unit_id: uuid.UUID,
    data: SummaryActionInput,
    svc: Annotated[SummaryService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    return await svc.action(unit_id, data, audit, admin["user_id"])


@admin_router.post(
    "/{unit_id}/media", response_model=SummaryMediaResponse, status_code=201, max_body_size=UPLOAD_BODY_LIMIT
)
async def upload_summary_image(
    unit_id: uuid.UUID,
    file: Annotated[UploadFile, File()],
    svc: Annotated[SummaryService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    blob = await file.read(10 * 1024 * 1024 + 1)
    return await svc.upload(unit_id, blob, audit, admin["user_id"])


@admin_router.get("/{unit_id}/media/{asset_id}")
async def admin_summary_media(
    unit_id: uuid.UUID, asset_id: uuid.UUID, svc: Annotated[SummaryService, Depends(service)]
):
    path, mime = await svc.media(unit_id, asset_id, admin=True)
    return FileResponse(
        path,
        media_type=mime,
        headers={
            "Cache-Control": "private, no-store",
            "X-Content-Type-Options": "nosniff",
        },
    )
