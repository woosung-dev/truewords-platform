"""답변 용어 치환 규칙 API 스키마."""

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class AnswerTermRuleResponse(BaseModel):
    id: uuid.UUID
    source_term: str
    target_term: str
    enabled: bool
    chatbot_ids: list[str] | None
    created_at: datetime
    updated_at: datetime


class AnswerTermRuleWrite(BaseModel):
    """만들기·고치기 공통 본문(전체 교체)."""

    source_term: str = Field(min_length=1, max_length=100)
    target_term: str = Field(min_length=1, max_length=100)
    enabled: bool = True
    # None = 모든 챗봇. 빈 목록은 허용하지 않는다(어디에도 적용되지 않는 규칙).
    chatbot_ids: list[str] | None = None

    @field_validator("source_term", "target_term")
    @classmethod
    def _strip(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("빈 표현은 쓸 수 없습니다")
        return value

    @field_validator("chatbot_ids")
    @classmethod
    def _not_empty(cls, value: list[str] | None) -> list[str] | None:
        if value is not None and not value:
            raise ValueError("챗봇을 하나 이상 고르세요")
        return value
