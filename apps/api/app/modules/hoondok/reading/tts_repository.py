"""AI 낭독 DB 접근 (PLAN-HD-011) — 사용량 예약·정산·합계."""

import uuid
from datetime import date, datetime

from sqlalchemy import delete, func, update
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.models import TtsUsage


class TtsRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def aired_paragraph(self, content_id: uuid.UUID, paragraph: int, today: date) -> tuple[str, str] | None:
        """today 나 그 전에 편성된 AI 훈독 콘텐츠의 (책, 원문 단락). 편성 전이거나 번호 밖이면 None."""
        aired = select(AiDailySchedule.content_id).where(col(AiDailySchedule.day) <= today)
        q = select(AiDailyContent).where(AiDailyContent.id == content_id, col(AiDailyContent.id).in_(aired))
        row = (await self.session.execute(q)).scalar_one_or_none()
        if row is None or not 0 <= paragraph < len(row.source_paragraphs):
            return None
        return row.volume, row.source_paragraphs[paragraph]

    async def month_chars(self, month: str) -> int:
        result = await self.session.execute(
            select(func.coalesce(func.sum(TtsUsage.chars), 0)).where(TtsUsage.month == month)
        )
        return int(result.scalar_one())

    async def user_chars_since(self, user_id: uuid.UUID, since: datetime) -> int:
        result = await self.session.execute(
            select(func.coalesce(func.sum(TtsUsage.chars), 0)).where(
                TtsUsage.user_id == user_id, TtsUsage.created_at >= since
            )
        )
        return int(result.scalar_one())

    async def add_usage(self, usage: TtsUsage) -> None:
        self.session.add(usage)
        await self.session.commit()

    async def settle_usage(self, usage_id: uuid.UUID, chars: int) -> None:
        """예약한 글자 수를 실제 과금 가능 글자 수로 바꾼다. 0 이면 지운다."""
        if chars <= 0:
            await self.session.execute(delete(TtsUsage).where(TtsUsage.id == usage_id))
        else:
            await self.session.execute(update(TtsUsage).where(TtsUsage.id == usage_id).values(chars=chars))
        await self.session.commit()

    async def release(self) -> None:
        """읽기만 한 트랜잭션을 끝내 커넥션을 풀에 돌려준다 — Google 호출 동안 커넥션을 쥐고 있지 않게."""
        await self.session.commit()
