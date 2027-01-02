"""관리자 오늘 운영 요약 라우터 — /admin/hoondok/stats (API-HD-073).

main.py 관리자 블록에 `_ADMIN_GATE` 로 등록한다. 읽기 전용이라 감사 기록을 남기지 않는다.
"""

from typing import Annotated

from fastapi import APIRouter, Depends

from app.modules.admin.dependencies import AdminPrincipal, get_current_admin, verify_csrf
from app.modules.hoondok.dependencies import get_hoondok_stats_service
from app.modules.hoondok.stats.stats_schemas import HoondokTodayStats
from app.modules.hoondok.stats.stats_service import HoondokStatsService

stats_admin_router = APIRouter(
    prefix="/admin/hoondok/stats",
    tags=["admin-hoondok"],
    dependencies=[Depends(verify_csrf)],
)


@stats_admin_router.get("/today", response_model=HoondokTodayStats)
async def get_today_stats(
    service: Annotated[HoondokStatsService, Depends(get_hoondok_stats_service)],
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> HoondokTodayStats:
    """API-HD-073 오늘 송출 점검·7일 콘텐츠 띠·처리 대기·오늘 지표. 개수만 담는다."""
    return await service.today()
