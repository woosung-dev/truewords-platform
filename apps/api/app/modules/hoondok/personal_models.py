"""맞춤 첫 말씀 답 — ENT-HD-037 hoondok_user_personal (API-HD-126~128).

관심 주제·요즘 마음·읽는 때·읽는 분량을 사용자당 한 행으로 둔다. 신앙·마음에 관한 민감한 값이라 화면 설정(ENT-HD-035)과
섞지 않고 따로 둔다. 본인 화면의 맞춤에만 쓴다 — 관리자 API·통계·로그·오류 수집에 싣지 않는다. 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import datetime

from sqlalchemy import JSON, CheckConstraint, Column, ForeignKey, String, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class UserPersonalRow(SQLModel, table=True):
    """ENT-HD-037 사용자당 1건. 답을 모두 비우면 행을 지운다."""

    __tablename__ = "hoondok_user_personal"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        CheckConstraint(
            "reading_time IS NULL OR reading_time IN ('dawn', 'commute', 'noon', 'night')",
            name="ck_hoondok_user_personal_reading_time",
        ),
        CheckConstraint(
            "reading_length IS NULL OR reading_length IN ('short', 'long')",
            name="ck_hoondok_user_personal_reading_length",
        ),
    )

    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), primary_key=True))
    # 고정 선택지 키 목록 — 읽을 때 다시 검증한다
    interests: list[str] = Field(sa_column=Column(JSON, nullable=False))
    moods: list[str] = Field(sa_column=Column(JSON, nullable=False))
    reading_time: str | None = Field(default=None, sa_column=Column(String(16), nullable=True))
    reading_length: str | None = Field(default=None, sa_column=Column(String(16), nullable=True))
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
