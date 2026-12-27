"""관리자 업로드 라우트 — 본문을 받기 전에 로그인부터 확인한다."""

from collections.abc import Callable, Coroutine
from typing import Any

from fastapi import Request, Response
from fastapi.routing import APIRoute

from app.core.common.body_limits import UPLOAD_BODY_LIMIT
from app.modules.admin.dependencies import get_current_admin


class AdminUploadRoute(APIRoute):
    """FastAPI 는 `Depends` 를 풀기 전에 multipart 본문을 끝까지 읽는다.

    그대로 두면 로그인하지 않은 요청이 수십 MB 를 디스크·메모리에 쌓을 수 있어, 상한을 올려 둔 업로드 라우트만 쿠키를 먼저
    본다. 권한 판단은 라우트의 `Depends` 가 그대로 한다.
    """

    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        handler = super().get_route_handler()
        if (self.max_body_size or 0) < UPLOAD_BODY_LIMIT:
            return handler

        async def check_admin_first(request: Request) -> Response:
            await get_current_admin(request)
            return await handler(request)

        return check_admin_first
