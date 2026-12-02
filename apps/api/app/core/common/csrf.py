"""관리자·훈독 라우터가 함께 쓰는 CSRF 검사 (한 곳에서만 정의한다)."""

from fastapi import HTTPException, Request, status


async def verify_csrf(request: Request) -> None:
    """상태 변경 요청(POST/PUT/PATCH/DELETE)에 대한 CSRF 방어.
    SameSite 쿠키 + 커스텀 헤더(SDK 가 자동 부착) 검증.

    audit 2차 C-2 (2026-05-15): PATCH 누락 보강. data_router 의
    /display-name PATCH 등 신규 도메인 변경 메서드가 통과하던 결함 fix.
    """
    if request.method in ("POST", "PUT", "PATCH", "DELETE"):
        if request.headers.get("X-Requested-With") != "XMLHttpRequest":
            raise HTTPException(
                status_code=status.HTTP_403_FORBIDDEN,
                detail="CSRF 검증 실패",
            )
