"""훈독 나눔 Repository — AsyncSession 은 여기만 보유한다."""

import uuid
from datetime import date, datetime

from sqlalchemy import delete, func
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.ai_daily_models import AiDailySchedule
from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.share_models import MeditationShare
from app.modules.identity.models import User

Row = tuple[MeditationShare, str]  # (나눔, 표시 이름)


class MeditationShareRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def scheduled_content(self, day: date) -> uuid.UUID | None:
        q = select(AiDailySchedule.content_id).where(AiDailySchedule.day == day)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def has_meditated(self, user_id: uuid.UUID, day: date) -> bool:
        q = select(func.count()).where(
            MissionLog.user_id == user_id, MissionLog.mission_date == day, MissionLog.kind == "meditate"
        )
        return int((await self.session.execute(q)).scalar_one()) > 0

    def _visible(self, day: date, content_id: uuid.UUID):
        return (
            col(MeditationShare.open_date) == day,
            col(MeditationShare.content_id) == content_id,
            col(MeditationShare.status) == "visible",
            col(User.deleted_at).is_(None),
        )

    async def count_visible(self, day: date, content_id: uuid.UUID) -> int:
        q = (
            select(func.count())
            .select_from(MeditationShare)
            .join(User, col(User.id) == MeditationShare.user_id)
            .where(*self._visible(day, content_id))
        )
        return int((await self.session.execute(q)).scalar_one())

    async def page_visible(self, day: date, content_id: uuid.UUID, before: datetime | None, limit: int) -> list[Row]:
        q = (
            select(MeditationShare, User.display_name)
            .join(User, col(User.id) == MeditationShare.user_id)
            .where(*self._visible(day, content_id))
            .order_by(col(MeditationShare.created_at).desc(), col(MeditationShare.id).desc())
            .limit(limit)
        )
        if before is not None:
            q = q.where(col(MeditationShare.created_at) < before)
        return [(share, str(name)) for share, name in (await self.session.execute(q)).all()]

    async def get_mine(
        self, user_id: uuid.UUID, day: date, content_id: uuid.UUID, *, lock: bool = False
    ) -> MeditationShare | None:
        q = select(MeditationShare).where(
            MeditationShare.user_id == user_id,
            MeditationShare.open_date == day,
            MeditationShare.content_id == content_id,
        )
        if lock:
            q = q.with_for_update()
        return (await self.session.execute(q)).scalar_one_or_none()

    async def save(self, share: MeditationShare) -> None:
        self.session.add(share)
        await self.session.commit()

    async def delete(self, share: MeditationShare) -> None:
        await self.session.delete(share)
        await self.session.commit()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션의 사용자 저장과 함께 커밋한다."""
        await self.session.execute(delete(MeditationShare).where(col(MeditationShare.user_id) == user_id))

    # --- 관리자 -------------------------------------------------------------

    async def page_admin(self, day: date | None, status: str | None, offset: int, limit: int) -> tuple[list[Row], int]:
        conds = []
        if day is not None:
            conds.append(col(MeditationShare.open_date) == day)
        if status is not None:
            conds.append(col(MeditationShare.status) == status)
        base = select(MeditationShare, User.display_name).join(User, col(User.id) == MeditationShare.user_id)
        q = base.where(*conds).order_by(col(MeditationShare.created_at).desc()).offset(offset).limit(limit)
        rows = [(share, str(name)) for share, name in (await self.session.execute(q)).all()]
        total_q = select(func.count()).select_from(MeditationShare).where(*conds)
        return rows, int((await self.session.execute(total_q)).scalar_one())

    async def get_locked(self, share_id: uuid.UUID) -> Row | None:
        """상태를 바꾸려고 읽는다 — 본인의 내리기(get_mine(lock=True))와 순서를 맞춰 숨김이 삭제에 묻히지 않게 한다."""
        q = (
            select(MeditationShare, User.display_name)
            .join(User, col(User.id) == MeditationShare.user_id)
            .where(MeditationShare.id == share_id)
            .with_for_update(of=MeditationShare)
        )
        row = (await self.session.execute(q)).first()
        return (row[0], str(row[1])) if row else None

    async def flush(self, share: MeditationShare) -> None:
        """관리자 변경 — flush 만 하고 감사 기록이 커밋한다."""
        self.session.add(share)
        await self.session.flush()
