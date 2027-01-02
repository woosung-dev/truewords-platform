"""훈독 API 라우터 — /hoondok/*. today·today/together 는 공개, missions·me 는 hoondok_token(admin_token 은 읽지 않는다)."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response, status

from app.modules.hoondok.dependencies import (
    get_hoondok_service,
    get_jeongseong_closing_service,
    get_jeongseong_service,
    get_mission_service,
    get_together_service,
)
from app.modules.hoondok.practice.schemas import (
    JeongseongClosingDetail,
    JeongseongClosingInput,
    JeongseongClosingListResponse,
    JeongseongClosingSaved,
    JeongseongCreate,
    JeongseongCurrentResponse,
    JeongseongPeriodResponse,
    MissionCompleteResponse,
    MissionKind,
    MonthHistoryResponse,
    SummaryResponse,
    TodayReadingResponse,
    TogetherTodayResponse,
)
from app.modules.hoondok.practice.service import (
    HoondokService,
    JeongseongClosingService,
    JeongseongService,
    MissionService,
)
from app.modules.hoondok.practice.together_service import TogetherService
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])

MONTH_PATTERN = r"^\d{4}-(0[1-9]|1[0-2])$"


@router.get("/today", response_model=TodayReadingResponse)
async def get_today(
    service: Annotated[HoondokService, Depends(get_hoondok_service)],
) -> TodayReadingResponse:
    """API-HD-001 오늘(KST) 말씀. 없으면 status=none, 철회면 withdrawn — 항상 200."""
    return await service.get_today()


@router.get("/today/together", response_model=TogetherTodayResponse)
async def get_together_today(
    service: Annotated[TogetherService, Depends(get_together_service)],
) -> TogetherTodayResponse:
    """API-HD-029 오늘(KST) 훈독하기를 마친 서로 다른 사용자 수(익명). 기준 미만이면 count=null — 항상 200, 인증 없음."""
    return await service.get_today()


@router.post(
    "/missions/{kind}/complete",
    response_model=MissionCompleteResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def complete_mission(
    kind: MissionKind,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MissionService, Depends(get_mission_service)],
) -> MissionCompleteResponse:
    """API-HD-005 오늘(KST) 미션 완료 기록. 409 같은 날 재요청, 422 알 수 없는 kind, 401 미인증."""
    return await service.complete(user.id, kind)


@router.get("/me/summary", response_model=SummaryResponse)
async def get_summary(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MissionService, Depends(get_mission_service)],
) -> SummaryResponse:
    """API-HD-004 오늘 3종 · 연속일 · 최대 · 누적 · 이번 주(read 기준). 401 미인증."""
    return await service.summary(user.id)


@router.get("/me/history", response_model=MonthHistoryResponse)
async def get_history(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[MissionService, Depends(get_mission_service)],
    month: Annotated[str | None, Query(pattern=MONTH_PATTERN, description="YYYY-MM. 생략 시 오늘(KST)의 월")] = None,
) -> MonthHistoryResponse:
    """API-HD-010 한 달의 날마다 read 완료 여부. 422 형식·연도 범위 위반, 401 미인증."""
    return await service.history(user.id, month)


@router.get("/me/jeongseong", response_model=JeongseongCurrentResponse)
async def get_jeongseong(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongService, Depends(get_jeongseong_service)],
) -> JeongseongCurrentResponse:
    """API-HD-009 진행 중인 정성 기간 + 진행률. 없거나 끝났으면(completed 로 정리) period=null. 401 미인증."""
    return await service.get_current(user.id)


@router.post(
    "/me/jeongseong",
    response_model=JeongseongPeriodResponse,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def create_jeongseong(
    data: JeongseongCreate,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongService, Depends(get_jeongseong_service)],
) -> JeongseongPeriodResponse:
    """API-HD-009 정성 기간 시작. 409 이미 진행 중, 422 검증(주제·기간·시작일 범위), 403 CSRF, 401 미인증."""
    return await service.create(user.id, data)


@router.delete("/me/jeongseong", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(verify_csrf)])
async def abandon_jeongseong(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongService, Depends(get_jeongseong_service)],
) -> None:
    """API-HD-009 진행 중인 정성 기간을 그만두기(abandoned). 404 없음, 403 CSRF, 401 미인증."""
    await service.abandon(user.id)


def _no_store(response: Response) -> None:
    # 맺기의 한 줄(note)은 본인 기록이라 브라우저·중간 캐시에 남기지 않는다.
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/jeongseong/closings", response_model=JeongseongClosingListResponse)
async def list_jeongseong_closings(
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongClosingService, Depends(get_jeongseong_closing_service)],
) -> JeongseongClosingListResponse:
    """API-HD-098 맺은 정성 전부, 최근 맺은 순. 401 미인증."""
    _no_store(response)
    return await service.list(user.id)


@router.get("/me/jeongseong/closings/{period_id}", response_model=JeongseongClosingDetail)
async def get_jeongseong_closing(
    period_id: uuid.UUID,
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongClosingService, Depends(get_jeongseong_closing_service)],
) -> JeongseongClosingDetail:
    """API-HD-099 맺은 정성 하나 + 고른 책갈피 + 그 기간에 받은 책갈피. 404 없음·남의 기간, 401 미인증."""
    _no_store(response)
    return await service.detail(user.id, period_id)


@router.put(
    "/me/jeongseong/closings/{period_id}",
    response_model=JeongseongClosingSaved,
    dependencies=[Depends(verify_csrf)],
)
async def save_jeongseong_closing(
    period_id: uuid.UUID,
    data: JeongseongClosingInput,
    response: Response,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[JeongseongClosingService, Depends(get_jeongseong_closing_service)],
) -> JeongseongClosingSaved:
    """API-HD-097 정성 맺기 저장(다시 맺으면 덮어쓴다). 404 없음·남의 기간, 409 아직 맺을 수 없음,
    422 검증(한 줄 40자·받지 않은 책갈피·맺은 날 범위), 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.save(user.id, period_id, data)
