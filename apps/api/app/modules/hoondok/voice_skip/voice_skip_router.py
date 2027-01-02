"""낭독 제외 항목 admin 라우터 — /admin/hoondok/voice-skip (API-HD-157~164).

훈독 권리 화면의 한 탭이라 권한도 권리 라우터와 같다 — main.py 의 `_ADMIN_GATE`, 로그인한 관리자, 상태 변경의 CSRF.
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, get_current_admin, verify_csrf
from app.modules.admin.service import AdminService
from app.modules.hoondok.dependencies import get_voice_skip_service
from app.modules.hoondok.voice_skip.voice_skip_schemas import (
    VoiceSkipBook,
    VoiceSkipBookItems,
    VoiceSkipBookWrite,
    VoiceSkipCounts,
    VoiceSkipItemResponse,
    VoiceSkipItemWrite,
    VoiceSkipOverview,
    VoiceSkipPreview,
    VoiceSkipPreviewInput,
)
from app.modules.hoondok.voice_skip.voice_skip_service import VoiceSkipService

voice_skip_admin_router = APIRouter(
    prefix="/admin/hoondok/voice-skip",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf), Depends(get_current_admin)],
)


@voice_skip_admin_router.get("", response_model=VoiceSkipOverview)
async def get_voice_skip(service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)]) -> VoiceSkipOverview:
    """API-HD-157 항목 전부와 원문을 공개한 책의 설정."""
    return await service.overview()


@voice_skip_admin_router.get("/counts", response_model=VoiceSkipCounts)
async def count_voice_skip(service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)]) -> VoiceSkipCounts:
    """API-HD-158 항목마다 공개한 책 전체에서 찾은 곳."""
    return await service.counts()


@voice_skip_admin_router.get("/book", response_model=VoiceSkipBookItems)
async def get_voice_skip_book(
    volume: Annotated[str, Query(min_length=1, max_length=512)],
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
) -> VoiceSkipBookItems:
    """API-HD-159 책 한 권에서 항목마다 찾은 곳과 예문. 404 원문을 공개한 책이 아님."""
    return await service.book_items(volume)


@voice_skip_admin_router.put("/book", response_model=VoiceSkipBook)
async def save_voice_skip_book(
    data: VoiceSkipBookWrite,
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> VoiceSkipBook:
    """API-HD-160 책이 읽지 않는 항목을 통째로 바꾼다. 404 원문을 공개한 책이 아님, 422 없는 항목."""
    return await service.save_book(data, audit, admin["user_id"])


@voice_skip_admin_router.post("/items", response_model=VoiceSkipItemResponse, status_code=status.HTTP_201_CREATED)
async def create_voice_skip_item(
    data: VoiceSkipItemWrite,
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> VoiceSkipItemResponse:
    """API-HD-161 항목 추가. 모든 책이 읽는 상태로 시작한다. 409 같은 이름, 422 쓸 수 없는 정규식."""
    return await service.create_item(data, audit, admin["user_id"])


@voice_skip_admin_router.put("/items/{item_id}", response_model=VoiceSkipItemResponse)
async def update_voice_skip_item(
    item_id: uuid.UUID,
    data: VoiceSkipItemWrite,
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> VoiceSkipItemResponse:
    """API-HD-162 이름과 정규식을 바꾼다. 이 항목을 안 읽는 책에 바로 적용된다. 404·409·422."""
    return await service.update_item(item_id, data, audit, admin["user_id"])


@voice_skip_admin_router.delete("/items/{item_id}", status_code=status.HTTP_204_NO_CONTENT)
async def delete_voice_skip_item(
    item_id: uuid.UUID,
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> Response:
    """API-HD-163 추가한 항목만 지운다. 책별 설정도 함께 지워진다. 404 없음, 409 처음부터 있던 항목."""
    await service.delete_item(item_id, audit, admin["user_id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)


@voice_skip_admin_router.post("/preview", response_model=VoiceSkipPreview)
async def preview_voice_skip(
    data: VoiceSkipPreviewInput,
    service: Annotated[VoiceSkipService, Depends(get_voice_skip_service)],
) -> VoiceSkipPreview:
    """API-HD-164 저장하기 전에 달라지는 곳을 센다. 아무것도 바꾸지 않아 감사 기록이 없다."""
    return await service.preview(data)
