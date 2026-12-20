"""한 줄 기록 라우터 — /hoondok/me/notes (API-HD-113~117·146·147). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다.

관리자 API 는 없다. 한 줄 본문은 본인에게만 돌려준다.
"""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status

from app.core.common.csrf import verify_csrf
from app.modules.hoondok.dependencies import get_note_service
from app.modules.hoondok.notes.notes_schemas import (
    LIST_LIMIT,
    LIST_LIMIT_MAX,
    DailyNoteInput,
    DailyNoteSaved,
    MeditateNoteInput,
    MeditateNoteList,
    MeditateNoteSaved,
    Note,
    NoteList,
    PrayNoteInput,
)
from app.modules.hoondok.notes.notes_service import NoteService
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.put("/me/notes/daily/{note_date}", response_model=DailyNoteSaved, dependencies=[Depends(verify_csrf)])
async def put_my_daily_note(
    note_date: date,
    data: DailyNoteInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> DailyNoteSaved:
    """API-HD-113 그날 오늘의 한 줄 저장(멱등). 빈 글이면 지운다. keep_existing 이면 이미 있는 한 줄을 그대로 둔다.
    422 서비스 오늘보다 뒤이거나 너무 오래된 날짜·글 200자 초과, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.save_daily(user.id, note_date, data)


@router.get("/me/notes/daily", response_model=NoteList)
async def list_my_daily_notes(
    response: Response,
    before: date | None = Query(default=None),
    limit: int = Query(default=LIST_LIMIT, ge=1, le=LIST_LIMIT_MAX),
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> NoteList:
    """API-HD-114 내 오늘의 한 줄 — 날짜 내림차순. before 는 그 날짜 미만. 401 미인증."""
    _no_store(response)
    return await service.list(user.id, "daily", before, limit)


@router.post(
    "/me/notes/pray",
    response_model=Note,
    status_code=status.HTTP_201_CREATED,
    dependencies=[Depends(verify_csrf)],
)
async def post_my_pray_note(
    data: PrayNoteInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> Note:
    """API-HD-115 마음 한 장 한 줄 남기기 — 쓸 때마다 한 건. 같은 id 로 다시 보내면 있는 한 줄을 돌려준다.
    422 날짜·빈 글·100자 초과, 409 남이 쓴 id, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.add_pray(user.id, data)


@router.get("/me/notes/pray", response_model=NoteList)
async def list_my_pray_notes(
    response: Response,
    before: date | None = Query(default=None),
    limit: int = Query(default=LIST_LIMIT, ge=1, le=LIST_LIMIT_MAX),
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> NoteList:
    """API-HD-116 내 마음 한 장 한 줄 — 날짜 내림차순(같은 날은 최근 순). limit 은 날짜 수. 401 미인증."""
    _no_store(response)
    return await service.list(user.id, "pray", before, limit)


@router.put("/me/notes/meditate", response_model=MeditateNoteSaved, dependencies=[Depends(verify_csrf)])
async def put_my_meditate_note(
    data: MeditateNoteInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> MeditateNoteSaved:
    """API-HD-146 AI 요약 묵상 질문의 답 저장 — (summary_id, question_index) 마다 한 건을 덮어쓴다(멱등). 빈 글이면 지운다.
    날짜는 서버가 정한다(저장한 서비스 하루). 422 글 500자 초과·질문 번호 범위 밖, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.save_meditate(user.id, data)


@router.get("/me/notes/meditate", response_model=MeditateNoteList)
async def list_my_meditate_notes(
    response: Response,
    volume: str | None = Query(default=None, min_length=1, max_length=512),
    summary_id: uuid.UUID | None = Query(default=None),
    before: date | None = Query(default=None),
    limit: int = Query(default=LIST_LIMIT, ge=1, le=LIST_LIMIT_MAX),
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> MeditateNoteList:
    """API-HD-147 내 묵상 답 — 날짜 내림차순(같은 날은 최근 순). volume·summary_id 로 좁힌다. limit 은 날짜 수. 401 미인증."""
    _no_store(response)
    return await service.list_meditate(user.id, volume, summary_id, before, limit)


@router.delete("/me/notes/{note_id}", status_code=status.HTTP_204_NO_CONTENT, dependencies=[Depends(verify_csrf)])
async def delete_my_note(
    note_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: NoteService = Depends(get_note_service),
) -> None:
    """API-HD-117 한 줄 지우기. 404 남의·없는 한 줄, 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.remove(user.id, note_id)
