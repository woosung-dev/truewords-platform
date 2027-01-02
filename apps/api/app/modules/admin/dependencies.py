"""관리자 DI 조립. Depends() 조립의 유일한 위치."""

import uuid
from typing import Annotated, TypedDict

from fastapi import Depends, HTTPException, Request, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.csrf import verify_csrf  # noqa: F401 — 기존 import 경로 유지
from app.core.common.database import get_async_session
from app.core.config import settings
from app.modules.admin.analytics_repository import AnalyticsRepository
from app.modules.admin.analytics_service import AnalyticsService
from app.modules.admin.auth import decode_access_token
from app.modules.admin.models import AdminRole
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService

COOKIE_NAME = "admin_token"


class AdminPrincipal(TypedDict):
    """get_current_admin 이 돌려주는 인증 주체 (런타임 값은 평범한 dict)."""

    user_id: uuid.UUID
    role: str
    email: str | None


async def get_admin_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> AdminRepository:
    return AdminRepository(session)


async def get_admin_service(
    repo: Annotated[AdminRepository, Depends(get_admin_repository)],
) -> AdminService:
    return AdminService(repo)


async def get_analytics_repository(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> AnalyticsRepository:
    return AnalyticsRepository(session)


async def get_analytics_service(
    repo: Annotated[AnalyticsRepository, Depends(get_analytics_repository)],
) -> AnalyticsService:
    return AnalyticsService(repo)


async def get_current_admin(request: Request) -> AdminPrincipal:
    """HttpOnly Cookie에서 JWT 토큰을 추출. 인증 실패 시 401."""
    token = request.cookies.get(COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="인증이 필요합니다",
        )
    payload = decode_access_token(token)
    if payload is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="유효하지 않은 토큰입니다",
        )
    return {
        "user_id": uuid.UUID(payload["sub"]),
        "role": payload.get("role", "admin"),
        "email": payload.get("email"),  # 구 토큰엔 없음 → None (재로그인 유도)
    }


# 역할 순서 — 뒤로 갈수록 권한이 넓다(AdminRole). 목록에 없는 역할은 아무 권한도 없다.
_ROLE_RANK = {AdminRole.VIEWER.value: 0, AdminRole.ADMIN.value: 1, AdminRole.SUPER_ADMIN.value: 2}


def require_admin_role(minimum: AdminRole):
    """`minimum` 이상 역할만 통과시키는 의존성을 만든다. 모자라면 403."""

    async def check(current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)]) -> AdminPrincipal:
        rank = _ROLE_RANK.get(current_admin.get("role") or "")
        if rank is None or rank < _ROLE_RANK[minimum.value]:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="이 작업을 할 권한이 없어요")
        return current_admin

    return check


# ponytail: 레드팀 시연 한시 게이트 — 시연 종료 후 AdminRole 기반 권한으로 교체/삭제.
# 계정은 env DEMO_ADMIN_EMAIL (settings.demo_admin_email). 코드에 개인 이메일을 두지 않는다.
def demo_admin_email() -> str:
    """게이트 이메일을 소문자·공백 정규화해 돌려준다. 미설정이면 빈 문자열."""
    return settings.demo_admin_email.strip().lower()


async def require_admin_gate(
    current_admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
) -> AdminPrincipal:
    """시연 기간: 게이트 계정만 admin API 허용. 그 외/구 토큰(email 無)/게이트 미설정은 403."""
    gate = demo_admin_email()
    # 빈 게이트와 빈 이메일이 "일치" 로 새지 않도록 미설정을 먼저 거른다.
    if not gate or (current_admin.get("email") or "").lower() != gate:
        raise HTTPException(
            status_code=status.HTTP_403_FORBIDDEN,
            detail="관리자 권한이 없습니다",
        )
    return current_admin
