"""훈독 배경음 라우터 — 공개 /hoondok/bgm/* (API-HD-083·084), 관리자 /admin/hoondok/bgm/* (API-HD-085·086).

공개는 인증 없이 켜진 곡만 준다. 관리자 라우터는 main.py 관리자 블록에 `_ADMIN_GATE` 로 등록하고
상태 변경은 라우터 레벨 verify_csrf, 변경마다 log_audit 한다.
"""

import uuid
from typing import Annotated, Literal

from fastapi import APIRouter, Depends, File, Form, Response, UploadFile, status
from fastapi.responses import FileResponse
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.body_limits import UPLOAD_BODY_LIMIT
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    get_current_admin,
    verify_csrf,
)
from app.modules.admin.service import AdminService
from app.modules.admin.upload_route import AdminUploadRoute
from app.modules.hoondok.bgm.bgm_repository import BgmRepository
from app.modules.hoondok.bgm.bgm_schemas import (
    BgmTrackAdmin,
    BgmTrackAdminListResponse,
    BgmTrackListResponse,
    BgmTrackUpdate,
)
from app.modules.hoondok.bgm.bgm_service import MAX_AUDIO_BYTES, BgmService
from app.modules.hoondok.media import MAX_IMAGE_BYTES

FileKind = Literal["image", "audio"]

router = APIRouter(prefix="/hoondok/bgm", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/bgm",
    tags=["admin-hoondok"],
    route_class=AdminUploadRoute,
    dependencies=[Depends(verify_csrf)],
)


async def get_bgm_service(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> BgmService:
    return BgmService(BgmRepository(session))


def _file(path, mime: str, *, public: bool) -> FileResponse:
    # 공개 파일 주소는 파일이 바뀌면 v 가 바뀐다 — 오래 캐시해도 된다. 관리자 미리보기는 캐시하지 않는다.
    cache = "public, max-age=604800" if public else "private, no-store"
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": cache, "X-Content-Type-Options": "nosniff"},
    )


async def _read(upload: UploadFile, limit: int) -> bytes:
    # 한도 +1 바이트만 읽는다 — 넘친 것은 서비스 검사가 413 으로 돌려보낸다.
    return await upload.read(limit + 1)


# --- 공개 -------------------------------------------------------------------


@router.get("/tracks", response_model=BgmTrackListResponse)
async def list_bgm_tracks(
    response: Response, service: Annotated[BgmService, Depends(get_bgm_service)]
) -> BgmTrackListResponse:
    """API-HD-083 켜진 배경음 목록(순서대로). 없으면 빈 목록 — 화면은 배경음 자리를 숨긴다."""
    response.headers["Cache-Control"] = "public, max-age=300"
    return await service.list_public()


@router.get("/tracks/{track_id}/{kind}", response_class=FileResponse)
async def get_bgm_file(track_id: uuid.UUID, kind: FileKind, service: Annotated[BgmService, Depends(get_bgm_service)]):
    """API-HD-084 그림·음원 파일. 음원은 Range 요청(구간 재생)을 받는다. 꺼진 곡은 404."""
    return _file(*await service.file(track_id, kind), public=True)


# --- 관리자 -------------------------------------------------------------------


@admin_router.get("/tracks", response_model=BgmTrackAdminListResponse)
async def admin_list_bgm_tracks(
    service: Annotated[BgmService, Depends(get_bgm_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> BgmTrackAdminListResponse:
    """API-HD-085 전체 배경음(꺼진 곡 포함)."""
    return await service.list_admin()


@admin_router.post(
    "/tracks",
    response_model=BgmTrackAdmin,
    status_code=status.HTTP_201_CREATED,
    max_body_size=UPLOAD_BODY_LIMIT,
)
async def admin_create_bgm_track(
    *,
    title: Annotated[str, Form(max_length=40)],
    description: Annotated[str, Form(max_length=120)] = "",
    is_active: Annotated[bool, Form()] = True,
    image: Annotated[UploadFile, File()],
    audio: Annotated[UploadFile, File()],
    service: Annotated[BgmService, Depends(get_bgm_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> BgmTrackAdmin:
    """API-HD-085 배경음 올리기 → 201. 그림(PNG·JPEG·WebP 10MB)·음원(MP3·M4A·OGG·WAV 20MB) 모두 필요하다. 맨 뒤 순서."""
    image_blob = await _read(image, MAX_IMAGE_BYTES)
    audio_blob = await _read(audio, MAX_AUDIO_BYTES)
    return await service.create(
        title,
        description,
        is_active,
        image_blob,
        audio_blob,
        admin_service,
        current_admin["user_id"],
    )


@admin_router.patch("/tracks/{track_id}", response_model=BgmTrackAdmin)
async def admin_update_bgm_track(
    track_id: uuid.UUID,
    data: BgmTrackUpdate,
    service: Annotated[BgmService, Depends(get_bgm_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> BgmTrackAdmin:
    """API-HD-086 제목·설명·켜고 끄기·순서."""
    return await service.update(track_id, data, admin_service, current_admin["user_id"])


@admin_router.put("/tracks/{track_id}/{kind}", response_model=BgmTrackAdmin, max_body_size=UPLOAD_BODY_LIMIT)
async def admin_replace_bgm_file(
    track_id: uuid.UUID,
    kind: FileKind,
    file: Annotated[UploadFile, File()],
    service: Annotated[BgmService, Depends(get_bgm_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> BgmTrackAdmin:
    """API-HD-086 그림 또는 음원만 바꾸기."""
    blob = await _read(file, MAX_IMAGE_BYTES if kind == "image" else MAX_AUDIO_BYTES)
    return await service.replace_file(track_id, kind, blob, admin_service, current_admin["user_id"])


@admin_router.get("/tracks/{track_id}/{kind}", response_class=FileResponse)
async def admin_get_bgm_file(
    track_id: uuid.UUID,
    kind: FileKind,
    service: Annotated[BgmService, Depends(get_bgm_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    """API-HD-086 꺼진 곡도 미리 듣고 본다."""
    return _file(*await service.file(track_id, kind, admin=True), public=False)


@admin_router.delete("/tracks/{track_id}", status_code=status.HTTP_204_NO_CONTENT)
async def admin_delete_bgm_track(
    track_id: uuid.UUID,
    service: Annotated[BgmService, Depends(get_bgm_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> Response:
    """API-HD-086 레코드와 파일을 함께 지운다 → 204."""
    await service.delete(track_id, admin_service, current_admin["user_id"])
    return Response(status_code=status.HTTP_204_NO_CONTENT)
