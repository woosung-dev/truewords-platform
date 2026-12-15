"""네 단계 훈독 기록 라우터 — /hoondok/me/meditate/record (API-HD-094)·records (API-HD-095·096)·
남긴 카드 record/card·record/cards (API-HD-107~110). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다.

관리자 API 는 없다. 진행 본문·고른 문장·다짐은 본인에게만 돌려준다.
"""

import uuid
from datetime import date

from fastapi import APIRouter, Depends, Query, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_schemas import (
    HISTORY_LIMIT,
    HISTORY_LIMIT_MAX,
    MeditationCard,
    MeditationCardInput,
    MeditationCardList,
    MeditationDay,
    MeditationHistory,
    MeditationRecordInput,
    MeditationRecordSaved,
    MyMeditationRecord,
)
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.dependencies import get_current_user
from app.modules.identity.models import User

router = APIRouter(prefix="/hoondok", tags=["hoondok"])


async def get_meditation_record_service(
    session: AsyncSession = Depends(get_async_session),
) -> MeditationRecordService:
    return MeditationRecordService(MeditationRecordRepository(session), MissionLogRepository(session))


def _no_store(response: Response) -> None:
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/me/meditate/record", response_model=MyMeditationRecord)
async def get_my_meditation_record(
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MyMeditationRecord:
    """API-HD-094 오늘(서버 훈독 날짜) 편성된 글에 대한 내 네 단계 훈독 기록. 없으면 record=null."""
    _no_store(response)
    return await service.mine(user)


@router.put("/me/meditate/record", response_model=MeditationRecordSaved, dependencies=[Depends(verify_csrf)])
async def put_my_meditation_record(
    data: MeditationRecordInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationRecordSaved:
    """API-HD-094 저장. source=user 는 덮어쓰고 source=guest 는 오늘 이미 마친 기록을 그대로 둔다.
    마친 진행이면 오늘 meditate 마침 기록도 함께 남긴다. 409 오늘 편성분이 아님."""
    _no_store(response)
    return await service.save(user, data)


@router.get("/me/meditate/records", response_model=MeditationHistory)
async def list_my_meditation_records(
    response: Response,
    before: date | None = Query(default=None),
    limit: int = Query(default=HISTORY_LIMIT, ge=1, le=HISTORY_LIMIT_MAX),
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationHistory:
    """API-HD-095 내 지난 네 단계 훈독 — 마친 기록만 날짜 내림차순. before 는 그 날짜 미만."""
    _no_store(response)
    return await service.history(user, before, limit)


@router.get("/me/meditate/records/{open_date}", response_model=MeditationDay)
async def get_my_meditation_day(
    open_date: date,
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationDay:
    """API-HD-096 그날 내 기록 하루 보기. 없거나 마치지 않았으면 404."""
    _no_store(response)
    return await service.day(user, open_date)


@router.put("/me/meditate/record/card", response_model=MeditationCard, dependencies=[Depends(verify_csrf)])
async def put_my_meditation_card(
    data: MeditationCardInput,
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationCard:
    """API-HD-107 오늘 마친 훈독의 카드 남기기·고치기(멱등, 하루 한 장).
    409 오늘 편성분이 아님·마치지 않음, 422 그날 말씀에 없는 문장·넣을 다짐 없음, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.keep_card(user, data)


@router.get("/me/meditate/record/cards", response_model=MeditationCardList)
async def list_my_meditation_cards(
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationCardList:
    """API-HD-108 내가 남긴 카드 — 남긴 시각 최근 순. 원문을 보여 줄 수 없게 된 글의 카드는 빠진다. 401 미인증."""
    _no_store(response)
    return await service.cards(user.id)


@router.delete(
    "/me/meditate/record/cards/{record_id}",
    status_code=status.HTTP_204_NO_CONTENT,
    dependencies=[Depends(verify_csrf)],
)
async def delete_my_meditation_card(
    record_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> None:
    """API-HD-109 남기지 않기 — 카드 칸을 비우고 담긴 모음에서도 뺀다(카드가 없어도 204). 404 남의·없는 기록, 403 CSRF, 401 미인증."""
    _no_store(response)
    await service.remove_card(user.id, record_id)


@router.post(
    "/me/meditate/record/cards/{record_id}/shared",
    response_model=MeditationCard,
    dependencies=[Depends(verify_csrf)],
)
async def mark_my_meditation_card_shared(
    record_id: uuid.UUID,
    response: Response,
    user: User = Depends(get_current_user),
    service: MeditationRecordService = Depends(get_meditation_record_service),
) -> MeditationCard:
    """API-HD-110 카드를 보냈다고 표시 — 처음 보낸 시각만 남긴다. 404 남긴 카드 없음, 403 CSRF, 401 미인증."""
    _no_store(response)
    return await service.mark_card_shared(user.id, record_id)
