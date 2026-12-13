"""훈독 공지 — ENT-HD-023 notice_categories · ENT-HD-024 notices (API-HD-078~082).

공지는 운영팀이 모두에게 알리는 게시글이다. 분류는 관리자가 만들고 지운다 — 고정 목록(안내·점검·행사 …)을 코드에 두지 않는다.
상태값은 Postgres ENUM 없이 varchar + 앱 검증(Literal)이다.
"""

import uuid
from datetime import datetime

from sqlalchemy import Column, ForeignKey, Index, Text, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow

NOTICE_STATUSES = ("draft", "published")


class NoticeCategory(SQLModel, table=True):
    """ENT-HD-023 공지 분류. 사용자 화면에는 게시된 공지가 있는 분류만 탭으로 나온다."""

    __tablename__ = "hoondok_notice_categories"  # pyright: ignore[reportAssignmentType]

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str = Field(max_length=20, unique=True)
    position: int = Field(default=0)  # 작은 값이 앞. 같으면 이름순
    created_at: datetime = Field(default_factory=utcnow)


class Notice(SQLModel, table=True):
    """ENT-HD-024 공지 글. 분류를 지우면 `category_id` 는 비고 글은 남는다(전체에서만 보인다).

    `published_at` 은 처음 게시한 시각이다. 초안으로 내렸다가 다시 게시해도 바꾸지 않는다 — 목록 순서·날짜 표시의 기준이다.
    """

    __tablename__ = "hoondok_notices"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (Index("ix_hoondok_notices_status_published_at", "status", "published_at"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    category_id: uuid.UUID | None = Field(
        default=None,
        sa_column=Column(
            Uuid,
            ForeignKey("hoondok_notice_categories.id", ondelete="SET NULL"),
            nullable=True,
            index=True,
        ),
    )
    title: str = Field(max_length=120)
    body: str = Field(sa_column=Column(Text, nullable=False))
    status: str = Field(default="draft", max_length=16, sa_column_kwargs={"server_default": "draft"})
    pinned: bool = Field(default=False, sa_column_kwargs={"server_default": "false"})
    published_at: datetime | None = Field(default=None)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
