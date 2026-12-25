"""한 줄 기록 — ENT-HD-033 hoondok_notes (API-HD-113~117·146·147).

로그인 사용자가 적은 "오늘의 한 줄"(daily)·"마음 한 장" 3단계 한 줄(pray)·AI 요약 묵상 질문의 답(meditate)의 원본이다.
본문(`text`)은 본인에게만 돌려주고 관리자 API·로그·감사 기록에 싣지 않는다. 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import date, datetime

from sqlalchemy import CheckConstraint, Column, ForeignKey, Index, Integer, String, Text, Uuid, text
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

NOTE_KINDS = ("daily", "pray", "meditate")


class HoondokNote(SQLModel, table=True):
    """ENT-HD-033 daily 는 사용자·날짜마다 1건(부분 unique), pray 는 쓸 때마다 1건씩 쌓인다.
    meditate 는 사용자·요약·질문 번호마다 1건(부분 unique)이고 덮어쓴다."""

    __tablename__ = "hoondok_notes"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        CheckConstraint("kind IN ('daily', 'pray', 'meditate')", name="ck_hoondok_notes_kind"),
        Index(
            "uq_hoondok_notes_daily_user_date",
            "user_id",
            "note_date",
            unique=True,
            postgresql_where=text("kind = 'daily'"),
            sqlite_where=text("kind = 'daily'"),
        ),
        Index(
            "uq_hoondok_notes_meditate_user_summary_question",
            "user_id",
            "summary_id",
            "question_index",
            unique=True,
            postgresql_where=text("kind = 'meditate'"),
            sqlite_where=text("kind = 'meditate'"),
        ),
    )

    # pray 는 클라이언트가 만든 id 를 그대로 쓴다 — 재전송이 같은 행을 다시 만들지 않는다
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    kind: str = Field(max_length=16)  # NOTE_KINDS
    note_date: date  # 서비스 하루(KST 05시 기준) 날짜
    card_id: uuid.UUID | None = Field(
        default=None, sa_column=Column(Uuid, nullable=True)
    )  # pray 의 말씀 카드 (FK 아님)
    # meditate 만 채운다. 요약이 내려가거나 다시 발행돼도 답이 남도록 FK 없이 저장 시점 값을 둔다
    summary_id: uuid.UUID | None = Field(default=None, sa_column=Column(Uuid, nullable=True))  # AI 요약 단위 id
    question_index: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))  # 묵상 질문 번호(0부터)
    question: str | None = Field(default=None, sa_column=Column(Text, nullable=True))  # 질문 문장 스냅숏
    volume: str | None = Field(default=None, sa_column=Column(String(512), nullable=True))  # 요약이 붙은 권
    section_position: int | None = Field(default=None, sa_column=Column(Integer, nullable=True))  # 목차 장 위치
    text: str = Field(sa_column=Column(Text, nullable=False))
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
