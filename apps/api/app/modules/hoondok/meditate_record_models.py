"""네 단계 훈독 기록 — ENT-HD-029 hoondok_meditation_records (API-HD-094).

로그인 사용자의 네 단계 훈독 진행(단계·밑줄·고른 답·적은 글·마침)의 원본이다. 하루·글마다 사용자당 1건.
본문(`progress`)은 본인에게만 돌려주고 관리자 API·로그·감사 기록에 싣지 않는다.
"""

import uuid
from datetime import date, datetime
from typing import Any

from sqlalchemy import JSON, Column, ForeignKey, Text, UniqueConstraint, Uuid, text
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class MeditationRecordRow(SQLModel, table=True):
    """ENT-HD-029 하루·콘텐츠마다 사용자당 1건. 다시 저장하면 덮어쓴다. 계정 삭제 시 하드 삭제한다."""

    __tablename__ = "hoondok_meditation_records"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        UniqueConstraint("user_id", "open_date", "content_id", name="uq_hoondok_meditation_records_user_day"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    content_id: uuid.UUID = Field(sa_column=Column(Uuid, nullable=False))  # AI 훈독 콘텐츠 id (FK 아님 — 나눔과 같다)
    open_date: date  # 서버 훈독 날짜(KST 05시 기준) = 그날 편성
    progress: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))  # 웹 Progress v2 (검증된 값만)
    finished_at: datetime | None = None  # 처음 마친 시각. 다시 하기로 finished=false 가 돼도 지우지 않는다
    # 남긴 카드(API-HD-107~112) — 하루·글마다 1장. 문장은 서버가 그날 본문(밑줄·대표 문장)에서 확인한 값만 둔다
    card_sentence: str | None = Field(default=None, sa_column=Column(Text, nullable=True))  # NULL = 남기지 않음
    card_include_vow: bool = Field(default=False, sa_column_kwargs={"server_default": text("false")})
    card_kept_at: datetime | None = None  # 처음 남긴 시각. 고쳐도 그대로, 남기지 않기로 비운다
    card_shared_at: datetime | None = None  # 처음 보낸 시각. NULL = 아직 보내지 않음
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
