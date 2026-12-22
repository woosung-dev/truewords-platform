"""말씀 서고 3계층·읽기 기록 계약 (API-HD-023~028). 상태값은 DB ENUM 없이 Literal 로 검증한다."""

import uuid
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field, model_validator

from app.modules.hoondok.practice.schemas import AuthorityGrade
from app.modules.hoondok.reading.pagination import PAGE_MAX_CHUNKS

RightStatus = Literal["pending", "allowed", "withdrawn"]


# --- API-HD-014 확장: 저작물 집계 ------------------------------------------


class LibraryCategoryRef(BaseModel):
    """저작물이 속한 서고 분류(ENT-HD-041). 숨긴 분류는 여기 오지 않는다."""

    id: uuid.UUID
    name: str


class LibraryCategoryPublic(BaseModel):
    """사용자에게 보이는 서고 분류. `series` 는 분류 안 순서대로 넣어 둔 시리즈 키다."""

    id: uuid.UUID
    name: str
    series: list[str]


class LibraryWork(BaseModel):
    """`book_series` 로 묶은 저작물 1건. 허용 권이 1건 이상인 시리즈만 목록에 오른다."""

    series: str
    title: str
    volume_count: int  # 원장에 등록된 전체 권 수(status 무관)
    allowed_count: int  # allowed 이면서 검색 또는 원문이 열린 권 수
    authority_grade: AuthorityGrade  # 허용 권의 최빈 등급(동률이면 R)
    scope_search: bool
    scope_full_text: bool
    # 관리자가 올린 표지 그림 주소(API-HD-091). 없으면 null — 화면은 글자 표지를 그린다.
    cover_url: str | None = None
    # 보이는 서고 분류(API-HD-148~151). 넣지 않았거나 숨긴 분류면 null — 화면은 "기타"로 묶는다.
    category: LibraryCategoryRef | None = None


# --- API-HD-023 시리즈 상세 -------------------------------------------------


class SeriesVolume(BaseModel):
    volume: str
    label: str
    total_chunks: int | None  # content_rights.chunk_count — 시드 전이면 None
    section_count: int
    scope_full_text: bool


class SeriesDetailResponse(BaseModel):
    series: str
    title: str
    authority_grade: AuthorityGrade
    volumes: list[SeriesVolume]


# --- API-HD-024 장 목차 -----------------------------------------------------


class SectionItem(BaseModel):
    position: int
    level: int
    title: str
    start_chunk_index: int
    end_chunk_index: int
    spoken_on: str | None
    place: str | None


class SectionsResponse(BaseModel):
    volume: str
    sections: list[SectionItem]


class WordSection(BaseModel):
    """API-HD-016 응답에 동봉하는 현재 구간 요약."""

    position: int
    level: int
    title: str


# --- API-HD-025 이어 읽기 ---------------------------------------------------


class ReadingPositionInput(BaseModel):
    chunk_index: int = Field(ge=0)


class ReadingPositionItem(BaseModel):
    volume: str
    chunk_index: int
    updated_at: datetime
    work_title: str
    series: str | None
    label: str


class ReadingPositionsResponse(BaseModel):
    items: list[ReadingPositionItem]


# --- API-HD-053 구절 형광펜 -------------------------------------------------
# 오프셋은 원문 뷰(API-HD-016) 청크 `display_text` 의 글자 위치다(끝은 배타). 한 구절은 여러 단락에
# 걸칠 수 있지만 한 구간 안이어야 한다 — 화면 하나에서만 고를 수 있기 때문이다. 구간 경계는 목차에 따라
# 달라지므로(pagination) 여기서는 한 화면이 넘을 수 없는 길이만 검사한다 — 구간 청크(PAGE_MAX_CHUNKS)에
# 칸 마지막 구간 끝에 붙는 다음 청크 하나(section_view)까지다.


class HighlightInput(BaseModel):
    volume: str = Field(min_length=1, max_length=512)
    chunk_id: str = Field(min_length=1, max_length=128)  # 시작 단락 — 원문 링크(`?chunk_id=`)에 쓴다
    start_chunk_index: int = Field(ge=0)
    start_offset: int = Field(ge=0)
    end_chunk_index: int = Field(ge=0)
    end_offset: int = Field(ge=0)
    quote: str = Field(min_length=1, max_length=4000)  # 고른 글 그대로. 목록 표시·재고정(re-anchor)에 쓴다
    color: int = Field(ge=1, le=3)
    note: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def check_range(self) -> "HighlightInput":
        """끝이 시작보다 뒤여야 하고, 한 구간 길이를 넘지 않아야 한다."""
        if (self.end_chunk_index, self.end_offset) <= (self.start_chunk_index, self.start_offset):
            raise ValueError("구절의 끝이 시작보다 앞에 있어요")
        if self.end_chunk_index - self.start_chunk_index > PAGE_MAX_CHUNKS:
            raise ValueError("한 구간 안의 구절만 칠할 수 있어요")
        return self


class HighlightPatch(BaseModel):
    """보낸 필드만 바꾼다. `note` 에 null·빈 문자열을 보내면 메모를 지운다."""

    color: int | None = Field(default=None, ge=1, le=3)
    note: str | None = Field(default=None, max_length=2000)

    @model_validator(mode="after")
    def check_color(self) -> "HighlightPatch":
        """형광펜은 색 없이 둘 수 없다 — 색을 보냈다면 null 이 아니어야 한다."""
        if "color" in self.model_fields_set and self.color is None:
            raise ValueError("형광펜은 색을 골라 주세요")
        return self


class HighlightItem(BaseModel):
    id: str
    volume: str
    chunk_id: str
    start_chunk_index: int
    start_offset: int
    end_chunk_index: int
    end_offset: int
    quote: str
    color: int
    note: str | None
    created_at: datetime
    updated_at: datetime
    work_title: str
    label: str
    # 원문(full_text)이 열린 권인지. 나의 기록은 false 면 quote·원문 링크를 가린다. 모르면 닫힌 쪽(false)으로 둔다.
    readable: bool = False


class HighlightsResponse(BaseModel):
    items: list[HighlightItem]


# --- API-HD-155 북마크 ------------------------------------------------------


class BookmarkInput(BaseModel):
    volume: str = Field(min_length=1, max_length=512)
    chunk_id: str = Field(min_length=1, max_length=128)  # 구간 첫 단락 — 원문 링크(`?chunk_id=`)에 쓴다
    chunk_index: int = Field(ge=0)
    excerpt: str = Field(min_length=1, max_length=300)  # 화면에 보인 본문 앞부분 — 목록 표시용


class BookmarkItem(BaseModel):
    id: str
    volume: str
    chunk_id: str
    chunk_index: int
    # 원문이 닫힌 권과 예전 북마크는 null 이다
    excerpt: str | None
    section_title: str | None
    created_at: datetime
    work_title: str
    label: str
    # 원문(full_text)이 열린 권인지. false 면 화면이 원문 링크를 만들지 않는다.
    readable: bool


class BookmarksResponse(BaseModel):
    items: list[BookmarkItem]


# --- API-HD-027·028 admin ---------------------------------------------------


class BulkRightsInput(BaseModel):
    book_series: str = Field(min_length=1, max_length=200)
    status: RightStatus
    scope_search: bool = False
    scope_full_text: bool = False
    scope_jeongseong: bool = False
    authority_grade: AuthorityGrade | None = None  # 미지정이면 기존 등급을 보존한다


class BulkRightsResponse(BaseModel):
    book_series: str
    updated: int


class SeriesSummaryItem(BaseModel):
    series: str
    title: str
    registered: int
    allowed: int
    pending: int
    withdrawn: int
    chunk_count: int | None
    # 관리자 미리보기 주소(API-HD-092). 없으면 null.
    cover_url: str | None = None


class SeriesSummaryResponse(BaseModel):
    items: list[SeriesSummaryItem]


class SeriesCoverResponse(BaseModel):
    """API-HD-092 표지 올리기·지우기 응답. 지우면 `cover_url` 이 null 이다."""

    series: str
    cover_url: str | None
