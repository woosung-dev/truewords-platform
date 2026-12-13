"""책갈피 개인화 — ENT-HD-028 hoondok_personalization (API-HD-093).

관심 주제·요즘 마음 선택지 id 만 계정에 둔다. 책갈피 고르기는 웹이 카드 목록을 받아 기기 안에서 한다.
행이 없으면 아직 고른 적이 없는 계정이다(웹은 이때만 이 기기에 남은 예전 값을 한 번 올린다). 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import datetime

from sqlalchemy import JSON, Column, DateTime, ForeignKey, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class HoondokPersonalization(SQLModel, table=True):
    """ENT-HD-028 사용자별 1건. PUT 이 전체를 바꾼다."""

    __tablename__ = "hoondok_personalization"  # pyright: ignore[reportAssignmentType]

    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), primary_key=True))
    interests: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))  # 관심 주제 id
    moods: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))  # 요즘 마음 id, 두 개까지
    updated_at: datetime = Field(default_factory=utcnow, sa_column=Column(DateTime(timezone=True), nullable=False))
