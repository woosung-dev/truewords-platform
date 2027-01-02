"""훈독 AI 낭독 목소리 API (PLAN-HD-011, API-HD-044·045·072·165).

목록(044)은 공개. 문장 음성(072·165)·단락 음성(045, 옛 앱 호환용)은 hoondok_token 로그인 사용자만 — 합성 비용이 드는 경로라
비로그인 읽기(원문·오늘 말씀은 공개)와 달리 계정을 요구한다. 비로그인은 클라이언트가 브라우저 음성을 쓴다.
"""

import uuid
from typing import Annotated, Any

from fastapi import APIRouter, Depends, Header, HTTPException, Path, Query, Request, status
from fastapi.responses import Response

from app.core.common.schemas import ErrorResponse
from app.modules.hoondok.dependencies import get_tts_service
from app.modules.hoondok.reading.tts_schemas import TtsVoicesResponse
from app.modules.hoondok.reading.tts_service import TtsAudio, TtsService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User
from app.modules.safety.middleware import extract_client_ip
from app.modules.safety.rate_limiter import RateLimiter

router = APIRouter(prefix="/hoondok/tts", tags=["hoondok"])

# 구간 20단락을 이어 들으며 다음 단락을 미리 받는다 — 정상 청취는 분당 10건 안팎이다. [가정] 인메모리·단일 워커.
# 계정마다 분당 60건. IP 는 여러 명이 한 IP 를 쓰는 모임(교회 Wi-Fi)을 위해 넉넉히 둔다.
# 비용은 요청 수가 아니라 글자 수 한도(월 상한·사용자 24시간 한도)가 막는다.
tts_user_limiter = RateLimiter(max_requests=60, window_seconds=60)
tts_ip_limiter = RateLimiter(max_requests=600, window_seconds=60)
# 파일 내용은 (목소리, 본문)에 묶여 바뀌지 않는다. 본문 정리 규칙이 바뀌어도 30일이면 새로 받는다.
AUDIO_CACHE_CONTROL = "private, max-age=2592000"
# 문장(072·165)은 같은 주소의 내용·문장 수가 나누기 규칙에 따라 바뀐다. 브라우저가 쓸 때마다 ETag 로 확인한다(304).
SENTENCE_CACHE_CONTROL = "private, no-cache"

_errors = {
    code: {"model": ErrorResponse, "description": desc}
    for code, desc in {
        401: "로그인 필요",
        403: "X-Requested-With 헤더 없음 — 다른 사이트에서 온 요청",
        404: "TTS_SOURCE_NOT_FOUND — 본문 없음·권리 없음·단락 번호 범위 밖",
        422: "TTS_INVALID_VOICE — 알 수 없는 목소리",
        429: "TTS_QUOTA_EXCEEDED — 이번 달 글자 상한 · TTS_USER_LIMIT_EXCEEDED — 사용자 24시간 한도 · "
        "RATE_LIMIT_EXCEEDED — 요청 빈도(잠시 뒤 재시도)",
        502: "TTS_UPSTREAM_FAILED — Google 오류·네트워크",
        503: "TTS_DISABLED — GOOGLE_TTS_API_KEY 미설정 또는 캐시 디렉터리 쓰기 불가",
        504: "TTS_TIMEOUT — 합성 시간 상한(45초) 초과",
    }.items()
}
_audio_responses = {200: {"content": {"audio/mpeg": {}}, "description": "단락 mp3"}, **_errors}
_sentence_responses: dict[int | str, dict[str, Any]] = {
    200: {
        "content": {"audio/mpeg": {}},
        "description": "문장 mp3",
        "headers": {"X-Tts-Sentence-Count": {"description": "이 단락의 문장 수", "schema": {"type": "integer"}}},
    },
    304: {"description": "If-None-Match 일치 — 본문 없음. ETag·문장 수 헤더는 그대로"},
    **_errors,
}


async def require_same_origin_fetch(request: Request) -> None:
    """단락 음성은 GET 이지만 사용자 한도·월 상한을 쓴다. 다른 사이트의 <audio src> 같은 요청이
    로그인 쿠키만으로 한도를 쓰지 못하게, 같은 origin 의 fetch 가 붙이는 커스텀 헤더를 요구한다."""
    if request.headers.get("X-Requested-With") != "XMLHttpRequest":
        raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="CSRF 검증 실패")


async def check_tts_limit(request: Request, user: Annotated[User, Depends(get_current_user)]) -> None:
    tts_ip_limiter.check(extract_client_ip(request))
    tts_user_limiter.check(f"user:{user.id}")


def _mp3(audio: TtsAudio, cache_control: str = AUDIO_CACHE_CONTROL) -> Response:
    headers = {"Cache-Control": cache_control, "ETag": audio.etag}
    if audio.sentence_count is not None:
        headers["X-Tts-Sentence-Count"] = str(audio.sentence_count)
    if audio.not_modified:
        return Response(status_code=status.HTTP_304_NOT_MODIFIED, headers=headers)
    headers["X-Tts-Cache"] = "hit" if audio.is_cached else "miss"
    return Response(content=audio.content, media_type="audio/mpeg", headers=headers)


@router.get("/voices", response_model=TtsVoicesResponse)
async def get_tts_voices(service: Annotated[TtsService, Depends(get_tts_service)]) -> TtsVoicesResponse:
    """API-HD-044 목소리 4종 + 켜짐 여부 + 이번 달 상한 도달 여부. 항상 200, 인증 없음."""
    return await service.voices()


@router.get(
    "/chunks/{chunk_id}",
    response_class=Response,
    responses=_audio_responses,
    dependencies=[Depends(require_same_origin_fetch), Depends(check_tts_limit)],
)
async def get_chunk_audio(
    chunk_id: Annotated[str, Path(max_length=128)],
    voice: Annotated[str, Query(max_length=16)],
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[TtsService, Depends(get_tts_service)],
) -> Response:
    """API-HD-045 원문 뷰 단락(청크) 1개의 mp3. 본문은 서버가 display_text 로 조회한다. 옛 앱 호환용 — 제거 예정."""
    return _mp3(await service.chunk_audio(chunk_id, voice, user.id))


@router.get(
    "/chunks/{chunk_id}/sentences/{index}",
    response_class=Response,
    responses=_sentence_responses,
    dependencies=[Depends(require_same_origin_fetch), Depends(check_tts_limit)],
)
async def get_sentence_audio(
    chunk_id: Annotated[str, Path(max_length=128)],
    index: Annotated[int, Path(ge=0, le=9999)],
    voice: Annotated[str, Query(max_length=16)],
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[TtsService, Depends(get_tts_service)],
    if_none_match: Annotated[str | None, Header(max_length=1024)] = None,
) -> Response:
    """API-HD-072 원문 뷰 단락(청크)의 index 번째 문장 mp3. 문장 자르기는 서버가 하고, 문장 수를 헤더로 알린다.
    브라우저는 매번 If-None-Match 로 확인하고, 그대로면 304 를 받는다."""
    audio = await service.sentence_audio(chunk_id, index, voice, user.id, if_none_match=if_none_match)
    return _mp3(audio, SENTENCE_CACHE_CONTROL)


@router.get(
    "/ai-daily/{content_id}/paragraphs/{paragraph}/sentences/{index}",
    response_class=Response,
    responses=_sentence_responses,
    dependencies=[Depends(require_same_origin_fetch), Depends(check_tts_limit)],
)
async def get_ai_daily_sentence_audio(
    content_id: uuid.UUID,
    paragraph: Annotated[int, Path(ge=0, le=999)],
    index: Annotated[int, Path(ge=0, le=9999)],
    voice: Annotated[str, Query(max_length=16)],
    user: Annotated[User, Depends(get_current_user)],
    service: Annotated[TtsService, Depends(get_tts_service)],
    if_none_match: Annotated[str | None, Header(max_length=1024)] = None,
) -> Response:
    """API-HD-165 오늘 훈독(새김) 원문 단락의 index 번째 문장 mp3. paragraph 는 source_paragraphs 의 순번(0부터)이다."""
    audio = await service.ai_daily_sentence_audio(
        content_id, paragraph, index, voice, user.id, if_none_match=if_none_match
    )
    return _mp3(audio, SENTENCE_CACHE_CONTROL)
