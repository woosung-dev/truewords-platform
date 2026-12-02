"""AI 훈독 콘텐츠 영속화."""

import uuid
from datetime import date

from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.core.errors import ConflictError
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailyImage
from app.modules.hoondok.models import ContentRight, VolumeSection

DATE_TAKEN = "이 날짜에 이미 공개된 콘텐츠가 있어요"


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

    async def published_on(self, open_date: date) -> AiDailyContent | None:
        q = select(AiDailyContent).where(
            AiDailyContent.open_date == open_date, col(AiDailyContent.published).is_(True)
        )
        return (await self.session.execute(q)).scalar_one_or_none()

    async def right_for(self, volume: str) -> ContentRight | None:
        q = select(ContentRight).where(ContentRight.volume == volume)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def sections(self, volume: str) -> list[VolumeSection]:
        q = select(VolumeSection).where(VolumeSection.volume == volume)
        return list((await self.session.execute(q.order_by(col(VolumeSection.position)))).scalars().all())

    async def save(self, row: AiDailyContent) -> AiDailyContent:
        self.session.add(row)
        try:
            await self.session.flush()
        except IntegrityError:
            # 유일 제약은 공개 오픈일 하나뿐이다. 서비스 사전 확인을 지나친 동시 공개가 여기 걸린다.
            await self.session.rollback()
            raise ConflictError(DATE_TAKEN) from None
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
