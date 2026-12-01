"""답변 용어 치환 규칙 Repository."""

import uuid

from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.admin.answer_term_models import AnswerTermRule


class AnswerTermRuleRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def list_all(self) -> list[AnswerTermRule]:
        result = await self.session.execute(select(AnswerTermRule).order_by(col(AnswerTermRule.created_at)))
        return list(result.scalars().all())

    async def list_enabled(self) -> list[AnswerTermRule]:
        result = await self.session.execute(select(AnswerTermRule).where(col(AnswerTermRule.enabled).is_(True)))
        return list(result.scalars().all())

    async def get(self, rule_id: uuid.UUID) -> AnswerTermRule | None:
        return await self.session.get(AnswerTermRule, rule_id)

    async def get_by_source(self, source_term: str) -> AnswerTermRule | None:
        result = await self.session.execute(select(AnswerTermRule).where(AnswerTermRule.source_term == source_term))
        return result.scalar_one_or_none()

    async def add(self, rule: AnswerTermRule) -> AnswerTermRule:
        self.session.add(rule)
        await self.session.flush()
        return rule

    async def delete(self, rule: AnswerTermRule) -> None:
        await self.session.delete(rule)
        await self.session.flush()

    async def commit(self) -> None:
        await self.session.commit()
