"""권리 운영: 관리자 게이트·CSRF·감사 기록을 편성과 동일하게 적용한다."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, File, UploadFile
from fastapi.responses import FileResponse

from app.core.common.body_limits import UPLOAD_BODY_LIMIT
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    get_current_admin,
    verify_csrf,
)
from app.modules.admin.service import AdminService
from app.modules.admin.upload_route import AdminUploadRoute
from app.modules.hoondok.dependencies import get_journey_service, get_library_service
from app.modules.hoondok.media import MAX_IMAGE_BYTES
from app.modules.hoondok.reading.journey_schemas import ContentRightInput, ContentRightResponse
from app.modules.hoondok.reading.journey_service import JourneyService
from app.modules.hoondok.reading.library_schemas import (
    BulkRightsInput,
    BulkRightsResponse,
    SeriesCoverResponse,
    SeriesSummaryResponse,
)
from app.modules.hoondok.reading.library_service import LibraryService

router = APIRouter(
    prefix="/admin/hoondok/content-rights",
    tags=["admin-hoondok"],
    route_class=AdminUploadRoute,
    dependencies=[Depends(verify_csrf)],
)


@router.get("", response_model=list[ContentRightResponse])
async def list_content_rights(
    service: Annotated[JourneyService, Depends(get_journey_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> list[ContentRightResponse]:
    return [ContentRightResponse.model_validate(r) for r in await service.list_rights()]


@router.post("", response_model=ContentRightResponse, status_code=201)
async def create_content_right(
    data: ContentRightInput,
    service: Annotated[JourneyService, Depends(get_journey_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> ContentRightResponse:
    right = await service.save_right_with_audit(data, audit, admin["user_id"])
    return ContentRightResponse.model_validate(right)


@router.post("/bulk", response_model=BulkRightsResponse)
async def bulk_update_content_rights(
    data: BulkRightsInput,
    service: Annotated[LibraryService, Depends(get_library_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> BulkRightsResponse:
    """API-HD-027 시리즈 일괄 승인·철회. 등급은 준 경우에만 바꾸고 감사 로그는 1건만 남긴다."""
    result = await service.bulk_update_with_audit(data, audit, admin["user_id"])
    return result


@router.get("/series", response_model=SeriesSummaryResponse)
async def get_series_summary(
    service: Annotated[LibraryService, Depends(get_library_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> SeriesSummaryResponse:
    """API-HD-028 시리즈별 등록·허용·대기·철회 수와 청크 합. 조회라 감사 로그를 남기지 않는다."""
    return await service.series_summary()


@router.get("/series/{series}/cover", response_class=FileResponse)
async def get_series_cover_admin(
    series: str,
    service: Annotated[LibraryService, Depends(get_library_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """API-HD-092 관리자 표지 미리보기 — 공개 여부와 무관하게 주고 캐시하지 않는다."""
    path, mime = await service.cover_file(series, admin=True)
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "private, no-store", "X-Content-Type-Options": "nosniff"},
    )


@router.put("/series/{series}/cover", response_model=SeriesCoverResponse, max_body_size=UPLOAD_BODY_LIMIT)
async def put_series_cover(
    series: str,
    file: Annotated[UploadFile, File()],
    service: Annotated[LibraryService, Depends(get_library_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> SeriesCoverResponse:
    """API-HD-092 저작물 표지 그림 올리기·바꾸기(PNG·JPEG·WebP, 10MB). 원장에 없는 시리즈는 404."""
    # 한도 +1 바이트만 읽는다 — 넘친 것은 서비스 검사가 413 으로 돌려보낸다.
    blob = await file.read(MAX_IMAGE_BYTES + 1)
    return await service.replace_cover(series, blob, audit, admin["user_id"])


@router.delete("/series/{series}/cover", response_model=SeriesCoverResponse)
async def delete_series_cover(
    series: str,
    service: Annotated[LibraryService, Depends(get_library_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> SeriesCoverResponse:
    """API-HD-092 표지 그림 지우기 — 서고는 글자 표지로 돌아간다. 표지가 없어도 같은 응답."""
    return await service.delete_cover(series, audit, admin["user_id"])


@router.put("/{right_id}", response_model=ContentRightResponse)
async def update_content_right(
    right_id: uuid.UUID,
    data: ContentRightInput,
    service: Annotated[JourneyService, Depends(get_journey_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> ContentRightResponse:
    right = await service.save_right_with_audit(data, audit, admin["user_id"], right_id)
    return ContentRightResponse.model_validate(right)
