"""훈독 공지 계약 (API-HD-078~082). 상태값은 DB ENUM 없이 Literal 로 검증한다."""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

NoticeStatus = Literal["draft", "published"]

CategoryName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
NoticeTitle = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]
NoticeBody = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20000)]


class NoticeCategoryPublic(BaseModel):
    id: uuid.UUID
    name: str


# --- 공개 (API-HD-078·079) ----------------------------------------------------


class NoticeSummary(BaseModel):
    """목록 한 줄. `excerpt` 는 본문 앞부분(공백을 한 칸으로 줄여 최대 80자)이다."""

    id: uuid.UUID
    title: str
    category: NoticeCategoryPublic | None
    pinned: bool
    published_at: datetime
    excerpt: str


class NoticeListResponse(BaseModel):
    """API-HD-078. `categories` 는 게시된 공지가 하나라도 있는 분류만(분류 필터와 상관없이 같은 목록)."""

    items: list[NoticeSummary]
    total: int
    page: int
    page_size: int
    categories: list[NoticeCategoryPublic]


class NoticeNeighbor(BaseModel):
    id: uuid.UUID
    title: str


class NoticeDetail(BaseModel):
    """API-HD-079. `prev` = 바로 전에 게시된 글(이전글), `next` = 바로 뒤에 게시된 글(다음글). 분류와 상관없이 게시 순서다."""

    id: uuid.UUID
    title: str
    category: NoticeCategoryPublic | None
    pinned: bool
    published_at: datetime
    body: str
    prev: NoticeNeighbor | None
    next: NoticeNeighbor | None


# --- admin 분류 (API-HD-080) --------------------------------------------------


class NoticeCategoryAdminItem(BaseModel):
    id: uuid.UUID
    name: str
    position: int
    notice_count: int  # 초안 포함 이 분류의 글 수
    published_count: int  # 사용자에게 보이는 글 수. 0 이면 사용자 화면에 탭이 없다


class NoticeCategoryAdminListResponse(BaseModel):
    items: list[NoticeCategoryAdminItem]


class NoticeCategoryCreate(BaseModel):
    name: CategoryName


class NoticeCategoryUpdate(BaseModel):
    model_config = ConfigDict(extra="forbid")

    name: CategoryName | None = None
    position: int | None = Field(default=None, ge=0, le=10000)


# --- admin 글 (API-HD-081·082) ------------------------------------------------


class NoticeAdminItem(BaseModel):
    id: uuid.UUID
    title: str
    body: str
    category: NoticeCategoryPublic | None
    status: NoticeStatus
    pinned: bool
    published_at: datetime | None
    created_at: datetime
    updated_at: datetime


class NoticeAdminListResponse(BaseModel):
    items: list[NoticeAdminItem]
    total: int
    page: int
    page_size: int


class NoticeAdminCreate(BaseModel):
    title: NoticeTitle
    body: NoticeBody
    category_id: uuid.UUID | None = None
    status: NoticeStatus = "draft"
    pinned: bool = False


class NoticeAdminUpdate(BaseModel):
    """보낸 필드만 바꾼다. `category_id: null` 은 분류 없음."""

    model_config = ConfigDict(extra="forbid")

    title: NoticeTitle | None = None
    body: NoticeBody | None = None
    category_id: uuid.UUID | None = None
    status: NoticeStatus | None = None
    pinned: bool | None = None
