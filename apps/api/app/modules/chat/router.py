"""채팅 API 라우터."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from fastapi.responses import StreamingResponse

from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_current_admin,
    require_admin_gate,
)
from app.modules.chat.anon_session import get_or_issue_session_id
from app.modules.chat.dependencies import (
    get_chat_service,
    get_optional_user_id,
)
from app.modules.chat.schemas import (
    ChatRequest,
    ChatResponse,
    FeedbackRequest,
    FeedbackResponse,
    SessionHistoryResponse,
    SessionListResponse,
)
from app.modules.chat.service import ChatService
from app.modules.safety.middleware import check_feedback_rate_limit, check_rate_limit

router = APIRouter(tags=["chat"])

# LLM 비용이 드는 답 생성 경로. 시연 챗 화면은 지웠고(DEC-PWA-026) 훈독 질문·AI 설명은 로그인·하루 횟수가 있는
# /hoondok/ask/stream 을 쓴다. 익명에게 열어 두면 그 비용 상한을 우회하므로 관리자 게이트 계정(검증용)만 허용한다.
# 게이트를 레이트리밋보다 먼저 둬 익명 요청은 카운터를 남기지 않고 401 로 끝난다.
_ANSWER_DEPS = [Depends(require_admin_gate), Depends(check_rate_limit)]


@router.post("/chat", response_model=ChatResponse, dependencies=_ANSWER_DEPS)
async def chat(
    request: ChatRequest,
    service: Annotated[ChatService, Depends(get_chat_service)],
    user_id: Annotated[uuid.UUID | None, Depends(get_optional_user_id)],
) -> ChatResponse:
    """RAG 기반 채팅 응답. 에러는 글로벌 exception_handler가 처리.

    로그인 상태면 세션을 사용자에게 귀속(user_id) → 대화 기록 목록 조회 대상.
    """
    return await service.process_chat(request, user_id)


@router.post("/chat/stream", response_model=None, dependencies=_ANSWER_DEPS)
async def chat_stream(
    request: ChatRequest,
    service: Annotated[ChatService, Depends(get_chat_service)],
    user_id: Annotated[uuid.UUID | None, Depends(get_optional_user_id)],
) -> StreamingResponse:
    """SSE 스트리밍 채팅. 에러는 글로벌 exception_handler가 처리."""
    return StreamingResponse(
        service.process_chat_stream(request, user_id),
        media_type="text/event-stream",
        headers={
            # Next 프록시의 gzip 버퍼링을 막아 각 SSE 이벤트를 즉시 전달한다.
            "Cache-Control": "no-cache, no-transform",
            "Connection": "keep-alive",
            "X-Accel-Buffering": "no",
        },
    )


@router.get("/chat/sessions", response_model=SessionListResponse)
async def list_my_sessions(
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    service: Annotated[ChatService, Depends(get_chat_service)],
    limit: int = 100,
    offset: int = 0,
) -> SessionListResponse:
    """내 대화 세션 목록 (최근 활동순). 로그인 필수 — 본인 세션만."""
    result = await service.list_user_sessions(current_admin["user_id"], min(limit, 200), max(offset, 0))
    return SessionListResponse(**result)


@router.get("/chat/sessions/{session_id}", response_model=SessionHistoryResponse)
async def get_session_history(
    session_id: uuid.UUID,
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    service: Annotated[ChatService, Depends(get_chat_service)],
) -> SessionHistoryResponse:
    """단일 세션 대화 이력. 로그인 필수 + 소유권 검증 (본인 세션만)."""
    result = await service.get_session_history(session_id, current_admin["user_id"])
    if result is None:
        raise HTTPException(status_code=status.HTTP_404_NOT_FOUND, detail="세션을 찾을 수 없습니다")
    return SessionHistoryResponse(**result)


@router.post(
    "/chat/feedback",
    response_model=FeedbackResponse,
    status_code=201,
    dependencies=[Depends(check_feedback_rate_limit)],
)
async def submit_feedback(
    request: FeedbackRequest,
    http_request: Request,
    http_response: Response,
    service: Annotated[ChatService, Depends(get_chat_service)],
) -> FeedbackResponse:
    """답변 피드백 upsert — 익명 세션(tw_anon_session 쿠키)별 메시지당 1행.

    같은 세션이 같은 메시지에 재제출하면 교체(UPDATE), 좋아요↔싫어요 전환도 교체.
    취소는 DELETE /chat/feedback/{message_id} 로 처리한다.
    """
    user_session_id = get_or_issue_session_id(http_request, http_response)
    action, feedback = await service.upsert_feedback(request, user_session_id)
    return FeedbackResponse(
        id=feedback.id,
        message_id=feedback.message_id,
        feedback_type=feedback.feedback_type,
        created_at=feedback.created_at,
        action=action,  # type: ignore[arg-type]
    )


@router.delete(
    "/chat/feedback/{message_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(check_feedback_rate_limit)],
)
async def delete_feedback(
    message_id: uuid.UUID,
    http_request: Request,
    http_response: Response,
    service: Annotated[ChatService, Depends(get_chat_service)],
) -> Response:
    """답변 피드백 취소 — 현재 세션의 해당 메시지 피드백 삭제. 없어도 멱등 204."""
    user_session_id = get_or_issue_session_id(http_request, http_response)
    await service.delete_feedback(message_id, user_session_id)
    # get_or_issue_session_id 가 Set-Cookie 를 걸 수 있으므로 동일 response 반환.
    http_response.status_code = status.HTTP_204_NO_CONTENT
    return http_response
