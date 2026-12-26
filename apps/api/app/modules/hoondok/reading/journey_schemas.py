"""권리·서고·정성 말씀 계약. 권리 상태는 DB ENUM 없이 검증한다."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

from app.modules.hoondok.practice.schemas import AuthorityGrade, DailyReadingPublic, TodayStatus
from app.modules.hoondok.reading.library_schemas import LibraryCategoryPublic, LibraryWork, WordSection


class ContentRightInput(BaseModel):
    volume: str = Field(min_length=1, max_length=512)
    status: Literal["pending", "allowed", "withdrawn"] = "pending"
    scope_search: bool = False
    scope_full_text: bool = False
    scope_jeongseong: bool = False
    work_title: str = Field(min_length=1, max_length=200)
    source_keys: list[str] = Field(default_factory=list, max_length=32)
    book_series: str | None = Field(default=None, max_length=200)
    authority_grade: AuthorityGrade = "R"
    note: str = Field(default="", max_length=2000)

    @field_validator("work_title")
    @classmethod
    def nonblank_title(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("표시 제목이 필요합니다")
        return value.strip()

    @field_validator("volume")
    @classmethod
    def nonblank_volume(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("저작물 식별자가 필요합니다")
        return value


class ContentRightResponse(ContentRightInput):
    model_config = ConfigDict(from_attributes=True)
    id: uuid.UUID
    # 시드 스크립트가 채우는 Qdrant 청크 수. 입력에는 없어 admin 저장이 덮어쓰지 않는다.
    chunk_count: int | None = None
    created_at: datetime
    updated_at: datetime


class LibraryItem(BaseModel):
    volume: str
    work_title: str
    scope_search: bool
    scope_full_text: bool
    source_keys: list[str]
    book_series: str | None
    authority_grade: AuthorityGrade


class LibraryResponse(BaseModel):
    items: list[LibraryItem]
    # API-HD-014 확장 — 저작물(시리즈) 집계. 기존 소비자를 위해 기본값을 둔다.
    works: list[LibraryWork] = Field(default_factory=list)
    # 보이는 서고 분류(순서 → 이름순). 분류가 없으면 빈 목록 — 화면은 분류 줄을 숨긴다.
    categories: list[LibraryCategoryPublic] = Field(default_factory=list)


class SkipRange(BaseModel):
    """낭독이 건너뛰는 글자 — display_text 위치, 끝 배타."""

    start: int
    end: int


class WordChunk(BaseModel):
    chunk_id: str
    chunk_index: int
    # 원본 청크. AI 설명·인용·검색은 이 값을 쓴다.
    text: str
    # 화면 표시용(PLAN-HD-008) — 앞 청크 겹침·페이지 번호 제거, PDF 줄바꿈 합침, 문단은 "\n\n".
    display_text: str
    # 이 구간에서 보일 display_text 범위(문단 경계, 끝 배타). 없으면 전부다 (API-HD-016).
    # 칸 첫 구간의 첫 청크는 제목 줄부터(view_start), 칸 마지막 구간 끝에 붙는 다음 청크는
    # 다음 칸 제목 줄 앞까지(view_end)만 보인다. 형광펜 오프셋은 그대로 display_text 기준이다.
    view_start: int | None = None
    view_end: int | None = None
    # 화면에서 감출 문단의 시작 오프셋(display_text 기준) — 책 안 차례 쪽, 쪽 이동 찌꺼기("back"), 구분선.
    # 글자는 그대로 두고 보이지만 않게 한다 (API-HD-016).
    hidden_starts: list[int] = Field(default_factory=list)
    # 이 책이 소리로 읽지 않는 글자. 화면은 흐리게 보이고 낭독은 뺀다(관리자 낭독 제외 항목, API-HD-157).
    skip_ranges: list[SkipRange] = Field(default_factory=list)


class WordSearchResult(WordChunk):
    work_title: str
    authority_grade: AuthorityGrade
    volume: str
    score: float
    can_read_full_text: bool


class WordSearchResponse(BaseModel):
    results: list[WordSearchResult]


class WordsResponse(BaseModel):
    authority_grade: AuthorityGrade
    volume: str
    work_title: str
    page: int
    page_size: int
    total_chunks: int
    total_pages: int
    chunks: list[WordChunk]
    body: str
    # API-HD-016 확장 — 반환 페이지 첫 청크를 품는 장. 목차가 없으면 None.
    section: WordSection | None = None
    # 구간은 목차 칸 경계에서 나뉜다. 이 구간이 그 칸의 몇 번째인지(1부터)와 칸을 나눈 구간 수.
    section_part: int = 1
    section_parts: int = 1
    # 다음 구간의 청크 수 — "다음 구간 · 약 n분" 표시용. 마지막 구간이면 None.
    next_page_size: int | None = None


class JeongseongTodayResponse(BaseModel):
    date: date
    status: TodayStatus
    reason: Literal["no_period", "upcoming", "no_candidates", "rights_withdrawn"] | None = None
    period_id: uuid.UUID | None = None
    reading: DailyReadingPublic | None = None


class ClientErrorInput(BaseModel):
    model_config = ConfigDict(extra="forbid")
    kind: Literal["sw_register", "install_prompt", "unhandled", "api_5xx", "push_subscribe"]
    path: str = Field(max_length=2048)
