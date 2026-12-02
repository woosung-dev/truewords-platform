"""관리자 AI 훈독 콘텐츠 계약. 생성 결과(draft)는 훈독 4단계(새김·발견·적용·기도) 구조다."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

# 길이 상한은 모델 지시(18~180자)보다 넉넉히 둔다. 관리자가 고쳐 쓸 여지를 막지 않으려는 안전 상한이다.
Text = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=600)]
Short = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=120)]


class AiDailyDraft(BaseModel):
    """모델 응답과 관리자 편집이 같은 검증을 탄다. 보기·실천은 정확히 3개."""

    title: Short
    opening: Text
    key_sentence: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    key_paragraph: int = Field(ge=1, le=999)
    discover_explanation: Text
    discover_question: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=300)]
    discover_options: list[Short] = Field(min_length=3, max_length=3)
    apply_explanation: Text
    apply_missions: list[Short] = Field(min_length=3, max_length=3)
    prayer: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=1000)]
    grounds: list[Annotated[int, Field(ge=1, le=999)]] = Field(default_factory=list, max_length=50)


class AiDailyCreate(BaseModel):
    model_config = ConfigDict(populate_by_name=True)

    slug: str = Field(min_length=1, max_length=100)
    paragraph_from: int = Field(alias="from", ge=1, le=999)
    paragraph_to: int = Field(alias="to", ge=1, le=999)


class AiDailyImportCheck(AiDailyCreate):
    """외부 AI(관리자 구독 앱) 결과 불러오기 — 검증만 하고 저장하지 않는다."""

    raw: str = Field(min_length=1, max_length=20000)
    # 파일 업로드는 true — 내용 전체가 정해진 키만 가진 JSON 객체 하나여야 한다(코드펜스·설명·여분 키 거절)
    strict: bool = False


class AiDailyImport(AiDailyCreate):
    """관리자가 불러와 검토·수정한 외부 AI 결과 등록. 원문은 서버가 범위로 다시 뽑는다."""

    draft: AiDailyDraft
    # 화면 표시·감사용 AI 이름(ChatGPT·Claude·Gemini·기타)
    source_label: Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=30)]


class AiDailyUpdate(BaseModel):
    version: int
    draft: AiDailyDraft


class AiDailyPublish(BaseModel):
    open_date: date  # KST 날짜


class AiDailyTocItem(BaseModel):
    """천성경 절 하나. 화면이 편 › 장 › 절 선택 상자로 묶는다."""

    slug: str
    pyeon_no: int
    pyeon_title: str
    jang_no: int
    jang_title: str
    jeol_no: int
    jeol_title: str
    paragraph_count: int


class AiDailyPreview(BaseModel):
    slug: str
    location_label: str
    paragraph_from: int
    paragraph_to: int
    # 소제목 문단도 포함한다. 번호로 시작하는 문단만 말씀이다.
    paragraphs: list[str]


class AiDailyPrompt(BaseModel):
    """외부 AI에 붙여넣을 메타 프롬프트(지시문 + 원문 + 출력 형식)."""

    slug: str
    location_label: str
    paragraph_from: int
    paragraph_to: int
    prompt: str


class AiDailyImportPreview(BaseModel):
    """불러온 결과 검토용. 저장 전이라 id·상태가 없다."""

    slug: str
    location_label: str
    paragraph_from: int
    paragraph_to: int
    source_paragraphs: list[str]
    draft: AiDailyDraft
    quote_ok: bool


AiDailyStatus = Literal["generating", "ready", "failed"]


class AiDailyListItem(BaseModel):
    id: uuid.UUID
    toc_slug: str
    location_label: str
    paragraph_from: int
    paragraph_to: int
    title: str | None = None
    status: AiDailyStatus
    quote_ok: bool
    open_date: date | None = None
    published: bool
    generated_at: datetime | None = None
    updated_at: datetime


AiDailyPlacement = Literal["cover", "s1", "s2", "s3", "s4"]
AiDailyPosition = Literal["above", "below"]
AiDailyImageKind = Literal["scene", "concept"]
Caption = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


class AiDailyImage(BaseModel):
    """콘텐츠 그림. sort_order 는 같은 자리(placement) 안의 0부터 순서다."""

    id: uuid.UUID
    url: str
    width: int
    height: int
    placement: AiDailyPlacement
    position: AiDailyPosition
    caption: str | None = None
    sort_order: int
    kind: AiDailyImageKind


class AiDailyImageUpdate(BaseModel):
    """보낸 필드만 바꾼다. 빈 설명("")은 설명 지우기다."""

    placement: AiDailyPlacement | None = None
    position: AiDailyPosition | None = None
    caption: Caption | None = None
    sort_order: int | None = Field(default=None, ge=0, le=3)


class AiDailyImagePrompt(BaseModel):
    """관리자 AI(ChatGPT·Gemini 등)에 붙여넣을 그림 프롬프트와 추천 자리."""

    kind: AiDailyImageKind
    style: Literal["watercolor", "soft_illust", "photo", "flat"]
    people: Literal["youth", "family", "all_ages", "none"]
    heaven_parent: Literal["light", "human", "symbol"]
    ratio: Literal["16:9", "4:5", "1:1"]
    text_in_image: Literal["none", "short"]
    placement: AiDailyPlacement
    prompt: str


class AiDailyResponse(AiDailyListItem):
    volume: str
    source_paragraphs: list[str]
    error_message: str | None = None
    model: str
    generation_started_at: datetime | None = None
    generation_seconds: float | None = None
    draft: AiDailyDraft | None = None
    version: int
    created_at: datetime
    images: list[AiDailyImage] = Field(default_factory=list)


class AiDailyToday(BaseModel):
    """공개 응답 — 생성 모델·오류·작성자 같은 관리 정보는 내보내지 않는다."""

    id: uuid.UUID
    open_date: date
    location_label: str
    paragraph_from: int
    paragraph_to: int
    source_paragraphs: list[str]
    content: AiDailyDraft
    images: list[AiDailyImage] = Field(default_factory=list)
