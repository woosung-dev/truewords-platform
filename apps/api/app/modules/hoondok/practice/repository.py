"""훈독 Repository — AsyncSession 은 여기만 보유한다."""

import uuid
from datetime import date

from sqlalchemy import delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.models import (
    CardReceipt,
    ClientErrorEvent,
    DailyReading,
    JeongseongClosing,
    JeongseongPeriod,
    JeongseongReading,
    MissionLog,
    OfficialJeongseong,
)
from app.modules.hoondok.practice.stars import star_condition
from app.modules.identity.models import User


class DailyReadingRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_by_date(self, reading_date: date) -> DailyReading | None:
        result = await self.session.execute(
            select(DailyReading).where(DailyReading.reading_date == reading_date)
        )
        return result.scalar_one_or_none()

    async def list_scheduled_dates(self, start: date, end: date) -> set[date]:
        """[start, end] 에서 편성이 살아 있는 날짜(철회 제외). 연속일(API-HD-004)이 빈 날을 가르는 데 쓴다 — 날짜 열만 읽는다."""
        result = await self.session.execute(
            select(DailyReading.reading_date).where(
                DailyReading.reading_date >= start,
                DailyReading.reading_date <= end,
                DailyReading.review_status != "withdrawn",
            )
        )
        return set(result.scalars().all())

    async def create(self, reading: DailyReading, *, commit: bool = True) -> DailyReading:
        """unique(reading_date) 위반은 IntegrityError 그대로 — 호출자가 409 로 바꾼다. 실패한 세션은 롤백해 재사용 가능하게 둔다."""
        return await self._save(reading, commit=commit)

    async def save(self, reading: DailyReading, *, commit: bool = True) -> DailyReading:
        """수정 저장. 날짜 변경으로 unique 를 어기면 IntegrityError."""
        return await self._save(reading, commit=commit)

    async def _save(self, reading: DailyReading, *, commit: bool = True) -> DailyReading:
        self.session.add(reading)
        try:
            if commit:
                await self.session.commit()
            else:
                await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(reading)
        return reading


class MissionLogRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def create(self, log: MissionLog) -> MissionLog:
        """unique(user·date·kind) 위반은 IntegrityError 그대로 — service 가 409 로 바꾼다."""
        self.session.add(log)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(log)
        return log

    def stage(self, log: MissionLog) -> None:
        """커밋하지 않고 세션에 올린다 — 같은 세션을 쓰는 호출자가 자기 저장과 함께 커밋한다(API-HD-094 마침 기록).
        unique(user·date·kind) 위반은 호출자의 커밋(또는 autoflush)에서 IntegrityError 로 난다."""
        self.session.add(log)

    async def list_dates(self, user_id: uuid.UUID, kind: str) -> list[date]:
        """한 사용자·한 종류의 완료일 전량 (베타 규모, 연속일 계산용)."""
        result = await self.session.execute(
            select(MissionLog.mission_date)
            .where(MissionLog.user_id == user_id, MissionLog.kind == kind)
            .order_by(MissionLog.mission_date)
        )
        return list(result.scalars().all())

    async def list_star_dates(self, user_id: uuid.UUID) -> list[date]:
        """한 사용자의 별이 켜진 날(중복 없음, 오름차순). 기준은 practice.stars.star_condition 하나다."""
        result = await self.session.execute(
            select(col(MissionLog.mission_date))
            .where(MissionLog.user_id == user_id, star_condition())
            .distinct()
            .order_by(col(MissionLog.mission_date))
        )
        return list(result.scalars().all())

    async def kinds_on(self, user_id: uuid.UUID, mission_date: date) -> set[str]:
        result = await self.session.execute(
            select(MissionLog.kind).where(MissionLog.user_id == user_id, MissionLog.mission_date == mission_date)
        )
        return set(result.scalars().all())

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 같은 세션을 쓰는 호출자가 사용자 저장과 함께 한 번에 커밋한다."""
        await self.session.execute(delete(MissionLog).where(MissionLog.user_id == user_id))

    async def count_users_on(self, mission_date: date, kind: str) -> int:
        """그날 그 kind 를 완료한 서로 다른 사용자 수 (API-HD-029). 소프트 삭제(deleted_at) 사용자는 뺀다.

        unique(user·date·kind) 라 사용자당 1행이지만 DISTINCT 로 그 가정에 기대지 않는다.
        """
        result = await self.session.execute(
            select(func.count(func.distinct(MissionLog.user_id)))
            .join(User, User.id == MissionLog.user_id)
            .where(MissionLog.mission_date == mission_date, MissionLog.kind == kind, User.deleted_at.is_(None))
        )
        return int(result.scalar_one())

    async def count_users_by_kind_on(self, mission_date: date) -> dict[str, int]:
        """그날 kind 마다 완료한 서로 다른 사용자 수 (API-HD-029 `missions`). 완료자가 없는 kind 는 키가 없다."""
        result = await self.session.execute(
            select(MissionLog.kind, func.count(func.distinct(MissionLog.user_id)))
            .join(User, col(User.id) == MissionLog.user_id)
            .where(MissionLog.mission_date == mission_date, col(User.deleted_at).is_(None))
            .group_by(MissionLog.kind)
        )
        return {str(kind): int(n) for kind, n in result.all()}


    async def count_star_users_on(self, mission_date: date) -> int:
        """그날 별이 켜진 서로 다른 사용자 수. 소프트 삭제(deleted_at) 사용자는 뺀다.

        한 사람이 여러 kind 를 마쳐도 1명이다(함께 읽기·관리자 "훈독 완료" — 별과 같은 star_condition 기준).
        """
        result = await self.session.execute(
            select(func.count(func.distinct(MissionLog.user_id)))
            .join(User, col(User.id) == col(MissionLog.user_id))
            .where(
                MissionLog.mission_date == mission_date,
                star_condition(),
                col(User.deleted_at).is_(None),
            )
        )
        return int(result.scalar_one())


class JeongseongRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_active(self, user_id: uuid.UUID) -> JeongseongPeriod | None:
        """진행 중(active) 개인 정성 기간. 부분 unique 가 사용자당 1건을 보장한다(공식 정성 참여는 따로)."""
        result = await self.session.execute(
            select(JeongseongPeriod)
            .where(
                JeongseongPeriod.user_id == user_id,
                JeongseongPeriod.status == "active",
                col(JeongseongPeriod.official_id).is_(None),
            )
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_active_official(self, user_id: uuid.UUID) -> JeongseongPeriod | None:
        """진행 중(active) 공식 정성 참여. 부분 unique 가 사용자당 1건을 보장한다."""
        result = await self.session.execute(
            select(JeongseongPeriod)
            .where(
                JeongseongPeriod.user_id == user_id,
                JeongseongPeriod.status == "active",
                col(JeongseongPeriod.official_id).is_not(None),
            )
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def get_official(self, official_id: uuid.UUID) -> OfficialJeongseong | None:
        return await self.session.get(OfficialJeongseong, official_id)

    async def add_closing_if_missing(self, period: JeongseongPeriod, closed_on: date) -> None:
        """끝난 공식 정성 참여를 정원의 마친 정성에 남긴다(나만 간직, 한 줄 없음). 이미 맺었으면 그대로 둔다. 커밋은 save 가 한다."""
        found = await self.session.execute(select(JeongseongClosing.id).where(JeongseongClosing.period_id == period.id))
        if found.first() is None:
            self.session.add(
                JeongseongClosing(period_id=period.id, user_id=period.user_id, note="", way="keep", closed_on=closed_on)
            )

    async def get_last_ended(self, user_id: uuid.UUID) -> JeongseongPeriod | None:
        """가장 최근에 끝난(completed·abandoned) 기간 1건.

        ended_at 순으로 고른다. 새 기간을 만들거나 그만두기 전에 끝난 active 를 먼저 completed 로 정리하므로
        ended_at 순서가 실제로 끝난 순서와 같다. 예정 기간을 그만두면 started_on 이 뒤 기간보다 늦을 수 있어
        started_on 으로는 고르지 않는다.
        """
        result = await self.session.execute(
            select(JeongseongPeriod)
            .where(
                JeongseongPeriod.user_id == user_id,
                col(JeongseongPeriod.status).in_(("completed", "abandoned")),
                col(JeongseongPeriod.official_id).is_(None),  # 마무리 카드는 개인 정성만
            )
            .order_by(JeongseongPeriod.ended_at.desc().nulls_last(), JeongseongPeriod.created_at.desc())
            .limit(1)
        )
        return result.scalar_one_or_none()

    async def create(self, period: JeongseongPeriod) -> JeongseongPeriod:
        """부분 unique(user·active) 위반은 IntegrityError 그대로 — service 가 409 로 바꾼다."""
        return await self._save(period)

    async def save(self, period: JeongseongPeriod) -> JeongseongPeriod:
        """상태 전이(completed·abandoned) 저장."""
        return await self._save(period)

    async def _save(self, period: JeongseongPeriod) -> JeongseongPeriod:
        self.session.add(period)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(period)
        return period

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. MissionLogRepository.delete_for_user 와 같은 규약."""
        # 자식 삭제 전에 부모를 잠가 새 말씀 저장이 DELETE 사이에 끼어들지 못하게 한다.
        locked = await self.session.execute(
            select(JeongseongPeriod.id).where(JeongseongPeriod.user_id == user_id).with_for_update()
        )
        period_ids = list(locked.scalars().all())
        await self.session.execute(delete(JeongseongReading).where(JeongseongReading.period_id.in_(period_ids)))
        await self.session.execute(delete(ClientErrorEvent).where(ClientErrorEvent.user_id == user_id))
        await self.session.execute(delete(JeongseongPeriod).where(JeongseongPeriod.user_id == user_id))


class JeongseongClosingRepository:
    """정성 맺기(ENT-HD-030). 저장은 커밋하지 않고 add 한 뒤 서비스가 commit() 한다."""

    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def get_period(
        self, user_id: uuid.UUID, period_id: uuid.UUID, *, for_update: bool = False
    ) -> JeongseongPeriod | None:
        """본인 기간만. for_update 는 같은 기간의 동시 맺기와 계정 삭제를 줄 세운다(SQLite 는 무시한다)."""
        q = select(JeongseongPeriod).where(JeongseongPeriod.id == period_id, JeongseongPeriod.user_id == user_id)
        if for_update:
            q = q.with_for_update()
        return (await self.session.execute(q)).scalar_one_or_none()

    async def get(self, period_id: uuid.UUID) -> JeongseongClosing | None:
        q = select(JeongseongClosing).where(JeongseongClosing.period_id == period_id)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def has_card(self, user_id: uuid.UUID, card_id: uuid.UUID) -> bool:
        """본인이 받은 책갈피인지(card_receipts). 카드 상태는 보지 않는다."""
        q = select(CardReceipt.id).where(CardReceipt.user_id == user_id, CardReceipt.card_id == card_id)
        return (await self.session.execute(q)).first() is not None

    async def list_for_user(self, user_id: uuid.UUID) -> list[tuple[JeongseongClosing, JeongseongPeriod]]:
        """본인 맺기 전부, 최근 맺은 순(closed_on, 같으면 나중에 저장한 것 먼저)."""
        q = (
            select(JeongseongClosing, JeongseongPeriod)
            .join(JeongseongPeriod, col(JeongseongPeriod.id) == col(JeongseongClosing.period_id))
            .where(JeongseongClosing.user_id == user_id)
            .order_by(col(JeongseongClosing.closed_on).desc(), col(JeongseongClosing.updated_at).desc())
        )
        return [(closing, period) for closing, period in (await self.session.execute(q)).all()]

    def add(self, closing: JeongseongClosing) -> None:
        self.session.add(closing)

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 기간(jeongseong_periods)을 지우기 전에 불려야 한다(FK)."""
        # 기간을 먼저 잠가 삭제 사이에 새 맺기가 끼어들지 못하게 한다(맺기 저장도 기간을 잠근다).
        await self.session.execute(
            select(JeongseongPeriod.id).where(JeongseongPeriod.user_id == user_id).with_for_update()
        )
        await self.session.execute(delete(JeongseongClosing).where(col(JeongseongClosing.user_id) == user_id))
