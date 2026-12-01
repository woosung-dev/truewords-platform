"""답변 용어 치환 규칙 Service."""

import uuid

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.errors import ConflictError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.admin.answer_term_models import AnswerTermRule
from app.modules.admin.answer_term_repository import AnswerTermRuleRepository
from app.modules.admin.answer_term_schemas import AnswerTermRuleWrite
from app.modules.safety.term_substitution import TermRule

_TABLE = "answer_term_rules"


def _duplicate(source_term: str) -> ConflictError:
    return ConflictError(detail=f"‘{source_term}’ 규칙이 이미 있습니다.")


class AnswerTermRuleService:
    def __init__(self, repo: AnswerTermRuleRepository) -> None:
        self.repo = repo

    async def list_all(self) -> list[AnswerTermRule]:
        return await self.repo.list_all()

    async def rules_for(self, chatbot_id: str | None) -> list[TermRule]:
        """이 챗봇 답변에 적용할 규칙. chatbot_id 가 없으면 '모든 챗봇' 규칙만."""
        return [
            TermRule(r.source_term, r.target_term)
            for r in await self.repo.list_enabled()
            if r.chatbot_ids is None or (chatbot_id is not None and chatbot_id in r.chatbot_ids)
        ]

    async def create(self, data: AnswerTermRuleWrite, audit: AdminService, actor_id: uuid.UUID) -> AnswerTermRule:
        if await self.repo.get_by_source(data.source_term):
            raise _duplicate(data.source_term)
        try:
            rule = await self.repo.add(AnswerTermRule(**data.model_dump()))
        except IntegrityError:
            await self.repo.session.rollback()
            raise _duplicate(data.source_term) from None
        await audit.log_audit(actor_id, "answer_term_rule.create", _TABLE, rule.id, data.model_dump(mode="json"))
        return rule

    async def update(
        self, rule_id: uuid.UUID, data: AnswerTermRuleWrite, audit: AdminService, actor_id: uuid.UUID
    ) -> AnswerTermRule:
        rule = await self._get(rule_id)
        other = await self.repo.get_by_source(data.source_term)
        if other is not None and other.id != rule_id:
            raise _duplicate(data.source_term)
        for key, value in data.model_dump().items():
            setattr(rule, key, value)
        rule.updated_at = utcnow()
        try:
            await self.repo.add(rule)
        except IntegrityError:
            await self.repo.session.rollback()
            raise _duplicate(data.source_term) from None
        await audit.log_audit(actor_id, "answer_term_rule.update", _TABLE, rule_id, data.model_dump(mode="json"))
        return rule

    async def delete(self, rule_id: uuid.UUID, audit: AdminService, actor_id: uuid.UUID) -> None:
        rule = await self._get(rule_id)
        changes = {"source_term": rule.source_term, "target_term": rule.target_term}
        await self.repo.delete(rule)
        await audit.log_audit(actor_id, "answer_term_rule.delete", _TABLE, rule_id, changes)

    async def _get(self, rule_id: uuid.UUID) -> AnswerTermRule:
        rule = await self.repo.get(rule_id)
        if rule is None:
            raise NotFoundError(detail="규칙을 찾을 수 없습니다")
        return rule
