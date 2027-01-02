"""챗봇 공개 API 라우터."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query

from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, get_current_admin, verify_csrf
from app.modules.admin.service import AdminService
from app.modules.chatbot.dependencies import get_chatbot_service
from app.modules.chatbot.schemas import (
    ChatbotConfigCreate,
    ChatbotConfigResponse,
    ChatbotConfigUpdate,
    ChatbotPublicResponse,
    PaginatedResponse,
)
from app.modules.chatbot.service import ChatbotService

router = APIRouter(tags=["chatbot"])


@router.get("/chatbots", response_model=list[ChatbotPublicResponse])
async def list_chatbots(
    service: Annotated[ChatbotService, Depends(get_chatbot_service)],
) -> list[ChatbotPublicResponse]:
    """활성화된 챗봇 목록 조회 (공개)."""
    configs = await service.list_active()
    return [ChatbotPublicResponse.model_validate(c, from_attributes=True) for c in configs]


# --- 관리자 전용 ---

admin_router = APIRouter(prefix="/admin/chatbot-configs", tags=["admin-chatbot"])


@admin_router.get("", response_model=PaginatedResponse[ChatbotConfigResponse])
async def list_all_configs(
    service: Annotated[ChatbotService, Depends(get_chatbot_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    active_only: Annotated[bool, Query()] = False,
) -> PaginatedResponse[ChatbotConfigResponse]:
    """챗봇 설정 목록 조회 (페이지네이션, created_at DESC). active_only 면 활성만, total 도 활성 기준."""
    items, total = await service.list_paginated(limit=limit, offset=offset, active_only=active_only)
    return PaginatedResponse(
        items=[ChatbotConfigResponse.model_validate(c, from_attributes=True) for c in items],
        total=total,
        limit=limit,
        offset=offset,
    )


@admin_router.get("/{config_id}", response_model=ChatbotConfigResponse)
async def get_config(
    config_id: uuid.UUID,
    service: Annotated[ChatbotService, Depends(get_chatbot_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> ChatbotConfigResponse:
    """챗봇 설정 단건 조회."""
    config = await service.get_by_id(config_id)
    return ChatbotConfigResponse.model_validate(config, from_attributes=True)


@admin_router.post("", response_model=ChatbotConfigResponse, status_code=201, dependencies=[Depends(verify_csrf)])
async def create_config(
    data: ChatbotConfigCreate,
    service: Annotated[ChatbotService, Depends(get_chatbot_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> ChatbotConfigResponse:
    config = await service.create_with_audit(data, admin_service, current_admin["user_id"])
    return ChatbotConfigResponse.model_validate(config, from_attributes=True)


@admin_router.put("/{config_id}", response_model=ChatbotConfigResponse, dependencies=[Depends(verify_csrf)])
async def update_config(
    config_id: uuid.UUID,
    data: ChatbotConfigUpdate,
    service: Annotated[ChatbotService, Depends(get_chatbot_service)],
    admin_service: Annotated[AdminService, Depends(get_admin_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> ChatbotConfigResponse:
    config = await service.update_with_audit(config_id, data, admin_service, current_admin["user_id"])
    return ChatbotConfigResponse.model_validate(config, from_attributes=True)
