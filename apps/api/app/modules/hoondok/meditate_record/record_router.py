"""네 단계 훈독 기록 라우터 — /hoondok/me/meditate/record (API-HD-094). 로그인 필수, 쓰기는 CSRF 헤더가 필요하다.

관리자 API 는 없다. 진행 본문은 본인에게만 돌려준다.
"""

from fastapi import APIRouter, Depends, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.csrf import verify_csrf
from app.core.common.database import get_async_session
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_schemas import (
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
