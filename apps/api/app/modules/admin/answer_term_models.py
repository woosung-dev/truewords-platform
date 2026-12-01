"""답변 용어 치환 규칙 DB 모델."""

import uuid
from datetime import datetime

from sqlalchemy import JSON
from sqlmodel import Column, Field, SQLModel

from app.core.common.clock import utcnow


class AnswerTermRule(SQLModel, table=True):
    __tablename__ = "answer_term_rules"

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    source_term: str = Field(unique=True, max_length=100)
    target_term: str = Field(max_length=100)
    enabled: bool = Field(default=True)
    # 적용할 챗봇 slug(chatbot_configs.chatbot_id) 목록. None 이면 모든 챗봇.
    chatbot_ids: list[str] | None = Field(default=None, sa_column=Column(JSON, nullable=True))
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
