"""한 줄 기록 — ENT-HD-033 hoondok_notes (API-HD-113~117).

로그인 사용자가 적은 "오늘의 한 줄"(daily)과 "마음 한 장" 3단계 한 줄(pray)의 원본이다.
본문(`text`)은 본인에게만 돌려주고 관리자 API·로그·감사 기록에 싣지 않는다. 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Column, ForeignKey, Index, Text, Uuid, text
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

NOTE_KINDS = ("daily", "pray")


class HoondokNote(SQLModel, table=True):
    """ENT-HD-033 daily 는 사용자·날짜마다 1건(부분 unique), pray 는 쓸 때마다 1건씩 쌓인다."""

    __tablename__ = "hoondok_notes"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        CheckConstraint("kind IN ('daily', 'pray')", name="ck_hoondok_notes_kind"),
        Index(
            "uq_hoondok_notes_daily_user_date",
            "user_id",
            "note_date",
            unique=True,
            postgresql_where=text("kind = 'daily'"),
            sqlite_where=text("kind = 'daily'"),
        ),
    )

    # pray 는 클라이언트가 만든 id 를 그대로 쓴다 — 재전송이 같은 행을 다시 만들지 않는다
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    kind: str = Field(max_length=16)  # NOTE_KINDS
    note_date: date  # 서비스 하루(KST 05시 기준) 날짜
    card_id: uuid.UUID | None = Field(default=None, sa_column=Column(Uuid, nullable=True))  # pray 의 말씀 카드 (FK 아님)
    text: str = Field(sa_column=Column(Text, nullable=False))
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
