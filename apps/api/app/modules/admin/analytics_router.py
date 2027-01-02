"""분석 대시보드 API 라우터.

audit P0-6 fix (2026-05-15): 룰 §3 "Router → Service → Repository" + "Dependencies
조립의 유일한 위치" 정합. 기존 `_get_repo` 내부 헬퍼 제거하고 모든 endpoint 가
`AnalyticsService` 를 통해 호출하도록 변경. Repository 조립은 `admin/dependencies.py`.
"""

from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Query

from app.modules.admin.analytics_schemas import (
    DailyCount,
    DailyModeCount,
    DashboardSummary,
    FeedbackDistribution,
    FeedbackSummary,
    NegativeFeedbackItem,
    QueryDetailResponse,
    QueryListResponse,
    SearchStats,
    SessionDetailResponse,
    TopQuery,
)
from app.modules.admin.analytics_service import AnalyticsService
from app.modules.admin.dependencies import AdminPrincipal, get_analytics_service, get_current_admin

router = APIRouter(prefix="/admin/analytics", tags=["analytics"])


@router.get("/dashboard-summary", response_model=DashboardSummary)
async def get_dashboard_summary(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> DashboardSummary:
    """대시보드 홈 요약 메트릭."""
    return DashboardSummary(**await service.get_dashboard_summary())


@router.get("/search/daily-trend", response_model=list[DailyCount])
async def get_daily_trend(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> list[DailyCount]:
    """일별 질문 수 트렌드."""
    rows = await service.get_daily_trend(days)
    return [DailyCount(**r) for r in rows]


@router.get("/modes/daily", response_model=list[DailyModeCount])
async def get_daily_modes(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> list[DailyModeCount]:
    """일별 resolved_answer_mode 분포 (BL-6 — 4주 시범 운영 baseline)."""
    rows = await service.get_daily_modes(days)
    return [DailyModeCount(**r) for r in rows]


@router.get("/search/stats", response_model=SearchStats)
async def get_search_stats(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=1, le=365)] = 30,
) -> SearchStats:
    """검색 통계 집계."""
    return SearchStats(**await service.get_search_stats(days))


@router.get("/search/top-queries", response_model=list[TopQuery])
async def get_top_queries(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=1, le=365)] = 30,
    limit: Annotated[int, Query(ge=1, le=50)] = 10,
) -> list[TopQuery]:
    """인기 질문 Top N."""
    rows = await service.get_top_queries(days, limit)
    return [TopQuery(**r) for r in rows]


@router.get("/feedback/summary", response_model=FeedbackSummary)
async def get_feedback_summary(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=0, le=365)] = 30,  # 0 = 전체 기간
) -> FeedbackSummary:
    """피드백 유형 분포. days=0 이면 전체 기간."""
    rows = await service.get_feedback_distribution(days)
    return FeedbackSummary(
        distribution=[FeedbackDistribution(**r) for r in rows],
    )


@router.get("/feedback/negative", response_model=list[NegativeFeedbackItem])
async def get_negative_feedback(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
) -> list[NegativeFeedbackItem]:
    """부정 피드백 목록 (backward compat — /feedback/list?polarity=negative 와 동일)."""
    rows = await service.get_feedback_list("negative", limit, offset)
    return [NegativeFeedbackItem(**r) for r in rows]


@router.get("/feedback/list", response_model=list[NegativeFeedbackItem])
async def get_feedback_list(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    polarity: Annotated[str, Query(pattern="^(positive|negative)$")] = "negative",
    limit: Annotated[int, Query(ge=1, le=100)] = 20,
    offset: Annotated[int, Query(ge=0)] = 0,
    days: Annotated[int, Query(ge=0, le=365)] = 0,  # 0 = 전체 기간
) -> list[NegativeFeedbackItem]:
    """피드백 목록 (긍정/부정) — polarity + 기간(days) 으로 필터링."""
    rows = await service.get_feedback_list(polarity, limit, offset, days)
    return [NegativeFeedbackItem(**r) for r in rows]


@router.get("/search/query-details", response_model=QueryDetailResponse)
async def get_query_details(
    query_text: Annotated[str, Query(min_length=1, max_length=1000)],
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    days: Annotated[int, Query(ge=1, le=365)] = 30,
    limit: Annotated[int, Query(ge=1, le=100)] = 50,
) -> QueryDetailResponse:
    """인기 질문의 모든 발생 상세 조회."""
    data = await service.get_query_details(query_text, days, limit)
    return QueryDetailResponse(**data)


@router.get("/sessions/{session_id}", response_model=SessionDetailResponse)
async def get_session_detail(
    session_id: UUID,
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> SessionDetailResponse:
    """세션 전체 메시지 + 반응/피드백/출처 inline (시간순).

    피드백 row 에서 어떤 대화 맥락이었는지 추적하기 위한 진입점.
    """
    data = await service.get_session_detail(session_id)
    if data is None:
        raise HTTPException(status_code=404, detail="session not found")
    return SessionDetailResponse(**data)


@router.get("/search/queries", response_model=QueryListResponse)
async def get_queries(
    service: Annotated[AnalyticsService, Depends(get_analytics_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
    q: Annotated[str, Query(max_length=500)] = "",
    days: Annotated[int, Query(ge=1, le=365)] = 30,
    sort: Annotated[str, Query(pattern="^(count_desc|count_asc|recent_desc|recent_asc)$")] = "count_desc",
    page: Annotated[int, Query(ge=1)] = 1,
    size: Annotated[int, Query(ge=1, le=100)] = 50,
) -> QueryListResponse:
    """고유 질문 집계 + 검색/정렬/페이지네이션."""
    data = await service.get_queries(q=q, days=days, sort=sort, page=page, size=size)
    return QueryListResponse(**data)
