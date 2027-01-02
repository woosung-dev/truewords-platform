"""말씀 서고 3계층·읽기 기록 API (API-HD-023~025·053·155).

서고·목차는 공개, `/hoondok/me/*` 는 `hoondok_token` 이며 쓰기는 CSRF 헤더를 요구한다.
목차 경로가 `/hoondok/sections/{volume:path}` 인 이유: `/hoondok/words/{volume:path}` 가 greedy 라
`/hoondok/words/<권>/sections` 를 volume 으로 삼켜 버린다(PLAN-HD-007 트랙 A 조사).
"""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, status
from fastapi.responses import FileResponse

from app.modules.hoondok.dependencies import get_library_service
from app.modules.hoondok.reading.journey_router import check_words_limit
from app.modules.hoondok.reading.library_schemas import (
    BookmarkInput,
    BookmarkItem,
    BookmarksResponse,
    HighlightInput,
    HighlightItem,
    HighlightPatch,
    HighlightsResponse,
    ReadingPositionInput,
    ReadingPositionItem,
    ReadingPositionsResponse,
    SectionsResponse,
    SeriesDetailResponse,
)
from app.modules.hoondok.reading.library_service import LibraryService
from app.modules.identity.dependencies import get_current_user, verify_csrf
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


@router.get("/library/{series}", response_model=SeriesDetailResponse)
async def get_series(
    series: str,
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> SeriesDetailResponse:
    """API-HD-023 시리즈의 허용 권 목록. 미등록·허용 0건은 404."""
    return await service.series_detail(series)


@router.get("/library/{series}/cover", response_class=FileResponse)
async def get_series_cover(
    series: str,
    service: Annotated[LibraryService, Depends(get_library_service)],
):
    """API-HD-091 저작물 표지 그림. 서고에 보이는 시리즈만 주고, 없으면 404(화면은 글자 표지).

    주소의 `v` 는 파일이 바뀌면 바뀐다 — 배경음 그림처럼 오래 캐시한다.
    """
    path, mime = await service.cover_file(series)
    return FileResponse(
        path,
        media_type=mime,
        headers={"Cache-Control": "public, max-age=604800", "X-Content-Type-Options": "nosniff"},
    )


@router.get(
    "/sections/{volume:path}",
    response_model=SectionsResponse,
    dependencies=[Depends(check_words_limit)],
)
async def get_sections(
    volume: str,
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> SectionsResponse:
    """API-HD-024 장 목차. 권리 게이트는 API-HD-016 과 같고 0건이면 빈 배열 200."""
    return await service.sections(volume)


@router.get("/me/reading-positions", response_model=ReadingPositionsResponse)
async def get_reading_positions(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
    limit: Annotated[int, Query(ge=1, le=50)] = 5,
    volume: Annotated[str | None, Query(max_length=512)] = None,
) -> ReadingPositionsResponse:
    """API-HD-025 이어 읽기 목록(최신순). `volume` 을 주면 그 권만. 401 미인증."""
    return await service.list_positions(user.id, limit, volume)


@router.put(
    "/me/reading-position/{volume:path}",
    response_model=ReadingPositionItem,
    dependencies=[Depends(verify_csrf)],
)
async def put_reading_position(
    volume: str,
    data: ReadingPositionInput,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> ReadingPositionItem:
    """API-HD-025 이어 읽기 upsert. 404 원문 미허용, 403 CSRF, 401 미인증."""
    return await service.save_position(user.id, volume, data.chunk_index)


@router.get("/me/highlights", response_model=HighlightsResponse)
async def get_highlights(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
    volume: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
) -> HighlightsResponse:
    """API-HD-053 내 구절 형광펜 목록(최신순). 본인 것만 나온다. 401 미인증."""
    return await service.list_highlights(user.id, volume, limit)


@router.post(
    "/me/highlights",
    response_model=HighlightItem,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def post_highlight(
    data: HighlightInput,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> HighlightItem:
    """API-HD-053 구절 형광펜 만들기. 422 범위 오류, 404 원문 미허용, 403 CSRF, 401 미인증."""
    return await service.create_highlight(user.id, data)


@router.patch(
    "/me/highlights/{highlight_id}",
    response_model=HighlightItem,
    dependencies=[Depends(verify_csrf)],
)
async def patch_highlight(
    highlight_id: uuid.UUID,
    data: HighlightPatch,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> HighlightItem:
    """API-HD-053 색·메모 바꾸기. 남의 것·없는 것은 404. 403 CSRF, 401 미인증."""
    return await service.update_highlight(user.id, highlight_id, data)


@router.delete(
    "/me/highlights/{highlight_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def delete_highlight(
    highlight_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> None:
    """API-HD-053 구절 형광펜 지우기(메모 포함). 본인 것만 지우고 없어도 204. 403 CSRF, 401 미인증."""
    await service.delete_highlight(user.id, highlight_id)


@router.get("/me/bookmarks", response_model=BookmarksResponse)
async def get_bookmarks(
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
    volume: Annotated[str | None, Query(max_length=512)] = None,
    limit: Annotated[int, Query(ge=1, le=500)] = 500,
) -> BookmarksResponse:
    """API-HD-155 내 북마크 목록(최신순). 본인 것만 나온다. 401 미인증."""
    return await service.list_bookmarks(user.id, volume, limit)


@router.post(
    "/me/bookmarks",
    response_model=BookmarkItem,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def post_bookmark(
    data: BookmarkInput,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> BookmarkItem:
    """API-HD-155 북마크하기. 같은 단락이면 있던 것을 돌려준다. 404 원문 미허용, 403 CSRF, 401 미인증."""
    return await service.add_bookmark(user.id, data)


@router.delete(
    "/me/bookmarks/{bookmark_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def delete_bookmark(
    bookmark_id: uuid.UUID,
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[LibraryService, Depends(get_library_service)],
) -> None:
    """API-HD-155 북마크 지우기. 본인 것만 지우고 없어도 204. 403 CSRF, 401 미인증."""
    await service.delete_bookmark(user.id, bookmark_id)
