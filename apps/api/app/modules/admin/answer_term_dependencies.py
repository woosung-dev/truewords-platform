"""답변 용어 치환 규칙 DI 조립."""

from typing import Annotated

from fastapi import Depends
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.database import get_async_session
from app.modules.admin.answer_term_repository import AnswerTermRuleRepository
from app.modules.admin.answer_term_service import AnswerTermRuleService


async def get_answer_term_rule_service(
    session: Annotated[AsyncSession, Depends(get_async_session)],
) -> AnswerTermRuleService:
    return AnswerTermRuleService(AnswerTermRuleRepository(session))
