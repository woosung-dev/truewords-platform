"""AI 훈독 콘텐츠 영속화."""

import uuid
from datetime import date

from sqlalchemy import case, func
from sqlalchemy import select as sa_select
from sqlalchemy.exc import IntegrityError
from sqlmodel import col, delete, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.errors import ConflictError
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailyImage, AiDailySchedule
from app.modules.hoondok.models import ContentRight, VolumeSection

SCHEDULE_RACE = "다른 곳에서 같은 날을 먼저 편성했어요. 새로 불러온 뒤 다시 해 주세요"
# (오늘까지 나간 횟수, 마지막으로 나간 날, 다음에 나갈 날, 편성된 가장 늦은 날)
AirStats = tuple[int, date | None, date | None, date | None]


class AiDailyRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def all(self) -> list[AiDailyContent]:
        q = select(AiDailyContent).order_by(col(AiDailyContent.created_at).desc())
        return list((await self.session.execute(q)).scalars().all())

    async def get(self, content_id: uuid.UUID, lock: bool = False) -> AiDailyContent | None:
        q = select(AiDailyContent).where(AiDailyContent.id == content_id)
        if lock:
            q = q.with_for_update()
        return (await self.session.execute(q)).scalar_one_or_none()

    async def scheduled_on(self, day: date) -> AiDailyContent | None:
        q = select(AiDailyContent).join(AiDailySchedule, col(AiDailySchedule.content_id) == AiDailyContent.id)
        return (await self.session.execute(q.where(AiDailySchedule.day == day))).scalar_one_or_none()

    async def visible_on(self, day: date, volume: str) -> AiDailyContent | None:
        """그날 사용자에게 보이는 편성 1건 — 편성됨 · 초안 있음 · 권리(허용·전문 공개). 웹 `GET /hoondok/ai-daily/today` 와 발송기가 함께 쓴다."""
        row = await self.scheduled_on(day)
        if row is None or not row.draft:
            return None
        right = await self.right_for(volume)
        return row if right and right.allows_full_text else None

    async def ready_ranges(self, volume: str, toc_slug: str) -> list[tuple[int, int]]:
        """같은 절의 준비된 글 구간(시작·끝 말씀 번호). 편성 여부는 보지 않는다."""
        q = sa_select(col(AiDailyContent.paragraph_from), col(AiDailyContent.paragraph_to)).where(
            col(AiDailyContent.volume) == volume,
            col(AiDailyContent.toc_slug) == toc_slug,
            col(AiDailyContent.status) == "ready",
        )
        return [(start, end) for start, end in (await self.session.execute(q)).all()]

    async def schedule_between(self, start: date, end: date) -> list[tuple[AiDailySchedule, AiDailyContent]]:
        q = (
            select(AiDailySchedule, AiDailyContent)
            .join(AiDailyContent, col(AiDailyContent.id) == AiDailySchedule.content_id)
            .where(col(AiDailySchedule.day) >= start, col(AiDailySchedule.day) <= end)
            .order_by(col(AiDailySchedule.day))
        )
        return [(s, c) for s, c in (await self.session.execute(q)).all()]

    async def schedule_days(self, days: list[date]) -> list[AiDailySchedule]:
        q = select(AiDailySchedule).where(col(AiDailySchedule.day).in_(days)).with_for_update()
        return list((await self.session.execute(q)).scalars().all())

    async def schedule_topics(self, days: list[date]) -> dict[date, str]:
        """날짜별 편성 주제 — 주제가 있는 날만 담는다. 잠그지 않는다(읽기 전용)."""
        q = select(col(AiDailySchedule.day), col(AiDailySchedule.topic)).where(
            col(AiDailySchedule.day).in_(days), col(AiDailySchedule.topic).is_not(None)
        )
        return {day: topic for day, topic in (await self.session.execute(q)).all() if topic}

    async def schedule_of(self, content_id: uuid.UUID) -> list[AiDailySchedule]:
        q = select(AiDailySchedule).where(AiDailySchedule.content_id == content_id)
        return list((await self.session.execute(q.order_by(col(AiDailySchedule.day)))).scalars().all())

    async def save_schedule(self, rows: list[AiDailySchedule]) -> None:
        self.session.add_all(rows)
        try:
            await self.session.flush()
        except IntegrityError:
            # 날짜가 기본 키다 — 같은 날을 동시에 새로 편성하면 늦은 쪽이 여기 걸린다
            await self.session.rollback()
            raise ConflictError(SCHEDULE_RACE) from None

    async def delete_schedule(self, days: list[date]) -> None:
        await self.session.execute(delete(AiDailySchedule).where(col(AiDailySchedule.day).in_(days)))
        await self.session.flush()

    async def air_stats(self, today: date, content_ids: list[uuid.UUID] | None = None) -> dict[uuid.UUID, AirStats]:
        """콘텐츠별 편성 집계를 한 번의 GROUP BY 로 낸다. 편성이 없는 콘텐츠는 키가 없다."""
        day = col(AiDailySchedule.day)
        aired = day <= today
        q = sa_select(
            col(AiDailySchedule.content_id),
            func.sum(case((aired, 1), else_=0)),
            func.max(case((aired, day))),
            func.min(case((day > today, day))),
            func.max(day),
        ).group_by(col(AiDailySchedule.content_id))
        if content_ids is not None:
            q = q.where(col(AiDailySchedule.content_id).in_(content_ids))
        return {
            content_id: (int(count or 0), last, upcoming, latest)
            for content_id, count, last, upcoming, latest in (await self.session.execute(q)).all()
        }

    async def ready(self) -> list[AiDailyContent]:
        q = select(AiDailyContent).where(AiDailyContent.status == "ready").order_by(col(AiDailyContent.created_at))
        return list((await self.session.execute(q)).scalars().all())

    async def right_for(self, volume: str) -> ContentRight | None:
        q = select(ContentRight).where(ContentRight.volume == volume)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def sections(self, volume: str) -> list[VolumeSection]:
        q = select(VolumeSection).where(VolumeSection.volume == volume)
        return list((await self.session.execute(q.order_by(col(VolumeSection.position)))).scalars().all())

    async def save(self, row: AiDailyContent) -> AiDailyContent:
        self.session.add(row)
        await self.session.flush()
        return row

    async def images(self, content_id: uuid.UUID) -> list[AiDailyImage]:
        q = select(AiDailyImage).where(AiDailyImage.content_id == content_id)
        q = q.order_by(col(AiDailyImage.placement), col(AiDailyImage.sort_order), col(AiDailyImage.created_at))
        return list((await self.session.execute(q)).scalars().all())

    async def save_image(self, image: AiDailyImage) -> AiDailyImage:
        self.session.add(image)
        await self.session.flush()
        return image

    async def delete_image(self, image: AiDailyImage) -> None:
        await self.session.delete(image)
        await self.session.flush()

    async def delete(self, row: AiDailyContent) -> None:
        await self.session.delete(row)
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()
