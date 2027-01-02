"""답변 용어 치환 규칙 관리자 API."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends

from app.modules.admin.answer_term_dependencies import get_answer_term_rule_service
from app.modules.admin.answer_term_schemas import AnswerTermRuleResponse, AnswerTermRuleWrite
from app.modules.admin.answer_term_service import AnswerTermRuleService
from app.modules.admin.dependencies import (
    Audit,
    CurrentAdmin,
    verify_csrf,
)

admin_router = APIRouter(prefix="/admin/answer-term-rules", tags=["admin-answer-terms"])


def _out(rule: object) -> AnswerTermRuleResponse:
    return AnswerTermRuleResponse.model_validate(rule, from_attributes=True)


@admin_router.get("", response_model=list[AnswerTermRuleResponse])
async def list_rules(
    service: Annotated[AnswerTermRuleService, Depends(get_answer_term_rule_service)],
    current_admin: CurrentAdmin,
) -> list[AnswerTermRuleResponse]:
    return [_out(r) for r in await service.list_all()]


@admin_router.post("", response_model=AnswerTermRuleResponse, status_code=201, dependencies=[Depends(verify_csrf)])
async def create_rule(
    data: AnswerTermRuleWrite,
    service: Annotated[AnswerTermRuleService, Depends(get_answer_term_rule_service)],
    admin_service: Audit,
    current_admin: CurrentAdmin,
) -> AnswerTermRuleResponse:
    return _out(await service.create(data, admin_service, current_admin["user_id"]))


@admin_router.put("/{rule_id}", response_model=AnswerTermRuleResponse, dependencies=[Depends(verify_csrf)])
async def update_rule(
    rule_id: uuid.UUID,
    data: AnswerTermRuleWrite,
    service: Annotated[AnswerTermRuleService, Depends(get_answer_term_rule_service)],
    admin_service: Audit,
    current_admin: CurrentAdmin,
) -> AnswerTermRuleResponse:
    return _out(await service.update(rule_id, data, admin_service, current_admin["user_id"]))


@admin_router.delete("/{rule_id}", status_code=204, dependencies=[Depends(verify_csrf)])
async def delete_rule(
    rule_id: uuid.UUID,
    service: Annotated[AnswerTermRuleService, Depends(get_answer_term_rule_service)],
    admin_service: Audit,
    current_admin: CurrentAdmin,
) -> None:
    await service.delete(rule_id, admin_service, current_admin["user_id"])
