"""관리자 AI 훈독 콘텐츠 — 절 말씀 범위로 생성한 하루 훈독 글(보관함)과 날짜별 편성표."""

import uuid
from datetime import date, datetime

from sqlalchemy import JSON, Column, ForeignKey, Index, Uuid, text
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

AI_DAILY_STATUSES = ("generating", "ready", "failed")
# 그림 자리(발견·적용 화면의 AI 해설 상자 안, 해설 위), 그림 종류(일상 장면·개념 비유)
AI_DAILY_PLACEMENTS = ("s2", "s3")
AI_DAILY_IMAGE_KINDS = ("scene", "concept")


# AI 훈독이 쓰는 권(content_rights.volume). 발송기도 같은 권리로 판정하므로 무거운 서비스 모듈 대신 여기에 둔다.
AI_DAILY_VOLUME = "천성경.pdf"


class AiDailyContent(SQLModel, table=True):
    """생성 원문은 생성 당시 스냅숏(source_paragraphs)으로 고정한다. 언제 내보낼지는 편성표(AiDailySchedule)가 정한다."""

    __tablename__ = "hoondok_ai_daily_contents"  # pyright: ignore[reportAssignmentType]
    # 옛 공개 방식의 인덱스·열(open_date·published)은 편성표로 옮긴 뒤 코드에서 쓰지 않는다. 다음 배포에서 삭제.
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
    open_date: date | None = Field(default=None)  # 쓰지 않음 — 다음 배포에서 삭제
    published: bool = Field(default=False)  # 쓰지 않음 — 다음 배포에서 삭제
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
    # 같은 자리 안의 0부터 순서. 서버가 빈틈 없이 다시 매긴다.
    sort_order: int = 0
    caption: str | None = Field(default=None, max_length=120)
    kind: str = Field(max_length=16)  # AI_DAILY_IMAGE_KINDS
    created_at: datetime = Field(default_factory=utcnow)


class AiDailySchedule(SQLModel, table=True):
    """편성표 — 날짜(KST)마다 콘텐츠 1건. 같은 콘텐츠를 여러 날에 다시 편성할 수 있다."""

    __tablename__ = "hoondok_ai_daily_schedule"  # pyright: ignore[reportAssignmentType]

    day: date = Field(primary_key=True)
    content_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("hoondok_ai_daily_contents.id"), nullable=False, index=True)
    )
    topic: str | None = Field(default=None, max_length=20)  # 편성 주제 — 책갈피 주제 태그 하나(cards/topics.py), QD
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
