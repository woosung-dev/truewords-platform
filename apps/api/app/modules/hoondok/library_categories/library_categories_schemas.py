"""서고 분류 관리 계약 (API-HD-148~151)."""

import uuid
from datetime import datetime
from typing import Annotated

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

CategoryName = Annotated[
    str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)
]
SeriesKey = Annotated[str, StringConstraints(min_length=1, max_length=200)]


class LibrarySeriesOption(BaseModel):
    """분류에 넣을 수 있는 시리즈(코드 상수). 관리자 화면의 책 고르기 목록이다."""

    series_key: str
    title: str


class LibraryCategoryAdminItem(BaseModel):
    id: uuid.UUID
    name: str
    sort_order: int
    is_visible: bool
    series_keys: list[str]  # 분류 안 순서대로
    created_at: datetime
    updated_at: datetime


class LibraryCategoryAdminListResponse(BaseModel):
    """API-HD-148. `series_options` 는 넣을 수 있는 시리즈 전부(어느 분류에 있든)."""

    items: list[LibraryCategoryAdminItem]
    series_options: list[LibrarySeriesOption]


class LibraryCategoryCreate(BaseModel):
    """API-HD-149. `series_keys` 의 순서가 분류 안 순서다. 다른 분류에 있던 시리즈는 이 분류로 옮긴다."""

    model_config = ConfigDict(extra="forbid")

    name: CategoryName
    is_visible: bool = True
    series_keys: list[SeriesKey] = Field(default_factory=list, max_length=100)


class LibraryCategoryUpdate(BaseModel):
    """API-HD-150. 보낸 필드만 바꾼다. `series_keys` 를 보내면 그 목록으로 통째로 바꾼다."""

    model_config = ConfigDict(extra="forbid")

    name: CategoryName | None = None
    is_visible: bool | None = None
    sort_order: int | None = Field(default=None, ge=0, le=10000)
    series_keys: list[SeriesKey] | None = Field(default=None, max_length=100)
