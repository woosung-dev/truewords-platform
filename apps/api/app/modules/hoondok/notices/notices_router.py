"""훈독 공지 공개 API (API-HD-078·079). 인증 없음 — 게시된 글만 보인다."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.modules.hoondok.dependencies import get_notice_service
from app.modules.hoondok.notices.notices_schemas import NoticeDetail, NoticeListResponse
from app.modules.hoondok.notices.notices_service import NoticeService

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


@router.get("/notices", response_model=NoticeListResponse)
async def list_notices(
    service: Annotated[NoticeService, Depends(get_notice_service)],
    category: Annotated[uuid.UUID | None, Query(description="분류 id. 없으면 전체")] = None,
    page: Annotated[int, Query(ge=1)] = 1,
    page_size: Annotated[int, Query(ge=1, le=50)] = 20,
) -> NoticeListResponse:
    """API-HD-078 게시된 공지 — 고정 글 먼저, 그다음 게시 최신순. `categories` 는 게시 글이 있는 분류만."""
    return await service.list(category, page, page_size)


@router.get("/notices/{notice_id}", response_model=NoticeDetail)
async def get_notice(
    notice_id: uuid.UUID, service: Annotated[NoticeService, Depends(get_notice_service)]
) -> NoticeDetail:
    """API-HD-079 공지 1건 + 이전글·다음글. 초안·없음은 404."""
    return await service.get(notice_id)
