"""네 단계 훈독 기록 (API-HD-094).

- 로그인 사용자의 진행 원본은 서버다. 날짜는 서버 훈독 날짜(`today_kst`, KST 05시 기준)이고 오늘 편성된 글에만 쓴다.
- source=user 는 덮어쓴다. source=guest(로그인 직후 비로그인 진행 올리기)는 오늘 기록이 이미 마친 상태면 그대로 둔다.
- 저장 결과가 마친 상태이고 오늘 meditate 마침 기록이 없으면 같은 트랜잭션에서 mission_logs 에 남긴다(이미 있으면 그대로).
  다시 하기로 finished=false 가 돼도 마침 기록·finished_at 은 지우지 않는다.
- 진행 본문(밑줄·고른 답·적은 글)은 로그·감사 기록에 남기지 않는다.
"""

import uuid
from collections.abc import Callable
from datetime import date

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_schemas import (
    MeditationProgress,
    MeditationRecord,
    MeditationRecordInput,
    MeditationRecordSaved,
    MyMeditationRecord,
)
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.models import User

NOT_TODAY = "오늘 훈독만 저장할 수 있어요"
MISSION_KIND = "meditate"


def _finished(row: MeditationRecordRow) -> bool:
    return row.progress.get("finished") is True


def _record(row: MeditationRecordRow) -> MeditationRecord:
    return MeditationRecord(
        content_id=row.content_id,
        open_date=row.open_date,
        progress=MeditationProgress.model_validate(row.progress),
        finished_at=row.finished_at,
        updated_at=row.updated_at,
    )


class MeditationRecordService:
    def __init__(
        self,
        repo: MeditationRecordRepository,
        missions: MissionLogRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        # 두 리포는 같은 세션을 쓴다 — 기록과 마침 기록이 한 번의 커밋으로 묶인다.
        self.repo = repo
        self.missions = missions
        self.today_fn = today_fn

    async def mine(self, user: User) -> MyMeditationRecord:
        today = self.today_fn()
        content_id = await self.repo.scheduled_content(today)
        row = await self.repo.get_mine(user.id, today, content_id) if content_id else None
        return MyMeditationRecord(record=_record(row) if row else None)

    async def save(self, user: User, data: MeditationRecordInput) -> MeditationRecordSaved:
        # 롤백하면 세션의 객체가 만료되므로(같은 요청 세션의 user 포함) id 를 먼저 꺼내 둔다
        user_id = user.id
        today = self.today_fn()
        if await self.repo.scheduled_content(today) != data.content_id:
            raise ConflictError(NOT_TODAY)
        try:
            return await self._save(user_id, today, data)
        except IntegrityError:
            # 같은 사용자의 동시 저장이 첫 행이나 마침 기록을 먼저 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._save(user_id, today, data)

    async def _save(self, user_id: uuid.UUID, today: date, data: MeditationRecordInput) -> MeditationRecordSaved:
        row = await self.repo.get_mine(user_id, today, data.content_id, for_update=True)
        kept = data.source == "guest" and row is not None and _finished(row)
        if not kept:
            now = utcnow()
            if row is None:
                row = MeditationRecordRow(user_id=user_id, content_id=data.content_id, open_date=today, progress={})
            row.progress = data.progress.model_dump(mode="json")
            if data.progress.finished and row.finished_at is None:
                row.finished_at = now
            row.updated_at = now
            self.repo.add(row)
        assert row is not None
        recorded = MISSION_KIND in await self.missions.kinds_on(user_id, today)
        if not recorded and _finished(row):
            self.missions.stage(MissionLog(user_id=user_id, mission_date=today, kind=MISSION_KIND))
            recorded = True
        await self.repo.commit()
        return MeditationRecordSaved(record=_record(row), kept_existing=kept, completion_recorded=recorded)
