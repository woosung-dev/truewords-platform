"""공식 정성 Repository — AsyncSession 은 여기만 보유한다."""

import uuid
from datetime import date

from sqlalchemy import func, update
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.models import JeongseongPeriod, OfficialJeongseong
from app.modules.identity.models import User


class OfficialJeongseongRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_all(self) -> list[OfficialJeongseong]:
        """전부, 시작일 최근 순. 협회 정성은 많지 않아 페이지를 두지 않는다."""
        result = await self.session.execute(
            select(OfficialJeongseong).order_by(
                col(OfficialJeongseong.started_on).desc(), col(OfficialJeongseong.created_at).desc()
            )
        )
        return list(result.scalars().all())

    async def list_starting_since(self, day: date) -> list[OfficialJeongseong]:
        """시작일이 day 이후인 것(기간은 최대 365일이라 day = 오늘 - 365 면 진행 중인 것도 들어온다), 시작일 순."""
        result = await self.session.execute(
            select(OfficialJeongseong)
            .where(OfficialJeongseong.started_on >= day)
            .order_by(col(OfficialJeongseong.started_on))
        )
        return list(result.scalars().all())

    async def get(self, official_id: uuid.UUID) -> OfficialJeongseong | None:
        return await self.session.get(OfficialJeongseong, official_id, populate_existing=True)

    async def participant_counts(self, official_ids: list[uuid.UUID]) -> dict[uuid.UUID, int]:
        """함께한 사람 수(그만둔 참여 제외, 탈퇴 계정 제외). 사람당 공식 정성 참여는 그만둔 뒤 다시 할 수 있어 distinct 로 센다."""
        if not official_ids:
            return {}
        result = await self.session.execute(
            select(JeongseongPeriod.official_id, func.count(func.distinct(JeongseongPeriod.user_id)))
            .join(User, col(User.id) == col(JeongseongPeriod.user_id))
            .where(
                col(JeongseongPeriod.official_id).in_(official_ids),
                JeongseongPeriod.status != "abandoned",
                col(User.deleted_at).is_(None),
            )
            .group_by(col(JeongseongPeriod.official_id))
        )
        return {official_id: int(count) for official_id, count in result.all() if official_id is not None}

    async def sync_participants(self, official: OfficialJeongseong) -> None:
        """참여 행에 공식 이름·시작일·기간을 맞춘다(시작 전 수정, 이름 수정). 커밋은 save 가 한다."""
        await self.session.execute(
            update(JeongseongPeriod)
            .where(col(JeongseongPeriod.official_id) == official.id)
            .values(topic=official.name, started_on=official.started_on, duration_days=official.duration_days)
        )

    async def save(self, official: OfficialJeongseong) -> OfficialJeongseong:
        """flush 만 한다 — 감사 기록(log_audit)이 같은 트랜잭션을 커밋한다."""
        self.session.add(official)
        await self.session.flush()
        return official

    async def rollback(self) -> None:
        await self.session.rollback()
