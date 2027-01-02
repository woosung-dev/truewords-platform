"""답변 용어 치환 규칙 DI 조립."""

from app.core.common.database import DbSession
from app.modules.admin.answer_term_repository import AnswerTermRuleRepository
from app.modules.admin.answer_term_service import AnswerTermRuleService


async def get_answer_term_rule_service(
    session: DbSession,
) -> AnswerTermRuleService:
    return AnswerTermRuleService(AnswerTermRuleRepository(session))
