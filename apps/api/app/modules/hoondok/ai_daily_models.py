"""관리자 AI 훈독 콘텐츠 — 절 말씀 범위로 생성한 하루 훈독 글과 오픈일 공개."""

import uuid
from datetime import date, datetime

from sqlalchemy import JSON, Column, ForeignKey, Index, Uuid, text
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

AI_DAILY_STATUSES = ("generating", "ready", "failed")
# 그림 자리(표지·새김·발견·적용·기도), 글 위/아래, 그림 종류(일상 장면·개념 비유)
AI_DAILY_PLACEMENTS = ("cover", "s1", "s2", "s3", "s4")
AI_DAILY_POSITIONS = ("above", "below")
AI_DAILY_IMAGE_KINDS = ("scene", "concept")


class AiDailyContent(SQLModel, table=True):
    """생성 원문은 생성 당시 스냅숏(source_paragraphs)으로 고정한다. 공개는 오픈일(KST)당 1건."""

    __tablename__ = "hoondok_ai_daily_contents"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        Index(
            "uq_hoondok_ai_daily_open_date_published",
            "open_date",
            unique=True,
            postgresql_where=text("published"),
            sqlite_where=text("published"),  # aiosqlite 테스트에서도 같은 제약을 재현한다
        ),
    )

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    volume: str = Field(max_length=512)
    toc_slug: str = Field(max_length=100, index=True)
    location_label: str = Field(max_length=300)
    paragraph_from: int
    paragraph_to: int
    source_paragraphs: list[str] = Field(sa_column=Column(JSON, nullable=False))
    status: str = Field(default="generating", max_length=16)  # AI_DAILY_STATUSES
    error_message: str | None = Field(default=None, max_length=1000)
    model: str = Field(max_length=100)
    generation_started_at: datetime | None = Field(default=None)
    generated_at: datetime | None = Field(default=None)
    generation_seconds: float | None = Field(default=None)
    draft: dict | None = Field(default=None, sa_column=Column(JSON, nullable=True))
    quote_ok: bool = Field(default=False)
    open_date: date | None = Field(default=None)  # KST
    published: bool = Field(default=False)
    # 편집·다시 생성마다 올린다. 늦게 끝난 옛 생성이 새 결과를 덮지 않게 생성 완료도 이 값으로 확인한다.
    version: int = 1
    created_by: uuid.UUID | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class AiDailyImage(SQLModel, table=True):
    """콘텐츠에 매단 그림. 파일은 미디어 폴더에 `{id}.{확장자}` 로 두고 레코드만 DB에 둔다."""

    __tablename__ = "hoondok_ai_daily_images"  # pyright: ignore[reportAssignmentType]

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    content_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid, ForeignKey("hoondok_ai_daily_contents.id", ondelete="CASCADE"), nullable=False, index=True
        )
    )
    filename: str = Field(max_length=100)
    mime_type: str = Field(max_length=40)
    width: int
    height: int
    placement: str = Field(max_length=8)  # AI_DAILY_PLACEMENTS
    position: str = Field(default="above", max_length=8)  # AI_DAILY_POSITIONS
    # 같은 자리 안의 0부터 순서. 서버가 빈틈 없이 다시 매긴다.
    sort_order: int = 0
    caption: str | None = Field(default=None, max_length=120)
    kind: str = Field(max_length=16)  # AI_DAILY_IMAGE_KINDS
    created_at: datetime = Field(default_factory=utcnow)
