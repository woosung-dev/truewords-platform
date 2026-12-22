"""훈독 나눔 — ENT-HD-026 hoondok_meditation_shares (API-HD-087~090, DEC-PWA-031).

네 단계 훈독을 마친 사용자가 **스스로 고른 것만** 올리는 오늘의 기록이다. 기본은 나누지 않음.
진행·밑줄·적은 글의 원본은 로그인 사용자면 ENT-HD-029(meditate_record_models)에 있고,
여기에는 사용자가 나누기를 누른 순간의 사본만 있다.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import JSON, Column, ForeignKey, Index, UniqueConstraint, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

SHARE_STATUSES = ("visible", "hidden")  # hidden = 관리자가 숨김


class MeditationShare(SQLModel, table=True):
    """ENT-HD-026 하루·콘텐츠마다 사용자당 1건. 다시 나누면 덮어쓴다. 계정 삭제 시 하드 삭제한다."""

    __tablename__ = "hoondok_meditation_shares"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        UniqueConstraint("user_id", "open_date", "content_id", name="uq_hoondok_meditation_shares_user_day"),
        Index("ix_hoondok_meditation_shares_day", "open_date", "content_id", "created_at"),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    content_id: uuid.UUID = Field(
        sa_column=Column(Uuid, nullable=False)
    )  # AI 훈독 콘텐츠 id (FK 아님 — 콘텐츠를 지워도 남긴다)
    open_date: date  # 나눈 날(KST) = 그날 편성
    marked: list[str] = Field(default_factory=list, sa_column=Column(JSON, nullable=False))  # 밑줄 글귀
    find_text: str = Field(default="", max_length=500)  # 발견 — 고른 답이나 내 말
    act_text: str = Field(default="", max_length=500)  # 적용 — 고른 실천이나 내 말
    show_name: bool = False  # false 면 "익명의 식구"
    status: str = Field(default="visible", max_length=16)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
