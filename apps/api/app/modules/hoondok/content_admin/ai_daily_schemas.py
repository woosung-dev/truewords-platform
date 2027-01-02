"""관리자 AI 훈독 콘텐츠 계약. 생성 결과(draft)는 훈독 4단계(새김·발견·적용·기도) 구조다."""

import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

from app.modules.hoondok.cards.topics import CardTopicTag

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
    # 외부 AI가 글과 함께 쓴 그림 장면 묘사(선택). 옛 형식·Gemini 생성은 없다. 화풍·금지 문장은 서버가 앞뒤에 붙인다.
    image_prompt: Annotated[str, StringConstraints(strip_whitespace=True, max_length=1000)] | None = None


class AiDailyCreate(BaseModel):
    model_config = ConfigDict(validate_by_name=True, validate_by_alias=True)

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


# 편성표 한도 — 한 번에 정하는 날 31일(한 달), 한 번에 보는 기간 62일(두 달) [가정]
MAX_SCHEDULE_DAYS = 31
MAX_SCHEDULE_SPAN = 62
# 대량 생성 7건(일주일), 외부 AI 한 번에 5건 [가정]
MAX_BATCH = 7
MAX_EXTERNAL_BATCH = 5


class AiDailyScheduleSet(BaseModel):
    """같은 콘텐츠를 여러 날에 편성한다. 이미 다른 콘텐츠가 있는 날은 바꾼다. 날짜는 KST."""

    days: list[date] = Field(min_length=1, max_length=MAX_SCHEDULE_DAYS)
    content_id: uuid.UUID


class AiDailyBatchCreate(BaseModel):
    """여러 범위를 한 번에 만든다. 생성은 백그라운드에서 한 건씩 차례로 돈다."""

    items: list[AiDailyCreate] = Field(min_length=1, max_length=MAX_BATCH)


class AiDailyExternalBatch(BaseModel):
    """외부 AI 한 번에 여러 범위 — 프롬프트 하나, 답은 범위 순서대로 JSON 배열."""

    items: list[AiDailyCreate] = Field(min_length=1, max_length=MAX_EXTERNAL_BATCH)


class AiDailyBatchImportCheck(AiDailyExternalBatch):
    raw: str = Field(min_length=1, max_length=100000)
    # 파일 업로드는 true — 내용 전체가 JSON 배열 하나여야 하고 원소마다 정해진 키만 둔다
    strict: bool = False


class AiDailyBatchImport(BaseModel):
    """검사를 통과한 항목만 보낸다. 하나라도 원문을 다시 뽑지 못하면 아무것도 저장하지 않는다."""

    items: list[AiDailyImport] = Field(min_length=1, max_length=MAX_EXTERNAL_BATCH)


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
    # 막지 않는 알림(image_prompt 없음, 기도문 맺음말 없음 등)
    warnings: list[str] = Field(default_factory=list)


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
    # 편성표 집계(KST) — 오늘까지 나간 횟수, 마지막으로 나간 날(오늘 포함), 다음에 나갈 날(내일부터)
    air_count: int = 0
    last_aired: date | None = None
    next_aired: date | None = None
    generated_at: datetime | None = None
    updated_at: datetime


AiDailyPlacement = Literal["s2", "s3"]
AiDailyImageKind = Literal["scene", "concept"]
Caption = Annotated[str, StringConstraints(strip_whitespace=True, max_length=120)]


class AiDailyImage(BaseModel):
    """콘텐츠 그림. sort_order 는 같은 자리(placement) 안의 0부터 순서다."""

    id: uuid.UUID
    url: str
    width: int
    height: int
    placement: AiDailyPlacement
    caption: str | None = None
    sort_order: int
    kind: AiDailyImageKind


class AiDailyImageUpdate(BaseModel):
    """보낸 필드만 바꾼다. 빈 설명("")은 설명 지우기다."""

    placement: AiDailyPlacement | None = None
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
    # 글을 쓴 AI가 준 장면 묘사로 만든 프롬프트면 true — 화면이 선택 칸을 숨긴다
    from_draft: bool = False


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


class AiDailyScheduleContent(BaseModel):
    id: uuid.UUID
    title: str | None = None
    location_label: str
    status: AiDailyStatus
    quote_ok: bool


class AiDailyScheduleDay(BaseModel):
    day: date
    content: AiDailyScheduleContent
    topic: str | None = None  # 편성 주제 — 책갈피 주제 태그 하나(API-HD-139), 비어 있을 수 있다


class AiDailyScheduleTopicSet(BaseModel):
    """편성된 날들의 주제를 한 번에 정한다(API-HD-139). null 이면 주제를 비운다."""

    days: list[date] = Field(min_length=1, max_length=MAX_SCHEDULE_DAYS)
    topic: CardTopicTag | None


class AiDailyPromptBatch(BaseModel):
    """여러 범위를 담은 메타 프롬프트 하나. items 는 범위 순서 그대로다."""

    items: list[AiDailyPreview]
    prompt: str


class AiDailyBatchCheckItem(BaseModel):
    """배열 원소 하나의 검사 결과. ok 이면 preview, 아니면 error."""

    index: int
    ok: bool
    error: str | None = None
    preview: AiDailyImportPreview | None = None


class AiDailyBatchCheck(BaseModel):
    items: list[AiDailyBatchCheckItem]


class AiDailyRange(BaseModel):
    """같은 절 안 다른 AI 훈독 글의 말씀 번호 구간. 글은 싣지 않는다."""

    paragraph_from: int
    paragraph_to: int


class AiDailyToday(BaseModel):
    """공개 응답 — 생성 모델·오류·작성자 같은 관리 정보는 내보내지 않는다."""

    id: uuid.UUID
    open_date: date  # 편성 날짜(오늘, KST)
    location_label: str
    paragraph_from: int
    paragraph_to: int
    paragraph_count: int  # 그 절(toc_slug)의 전체 말씀 수
    volume: str  # 원문 권(content_rights.volume) — 책에서 앞뒤로 읽기·권리 판정에 쓴다
    # 같은 절에서 이 구간 바로 앞·뒤에 있는 준비된 글의 구간(번호만, 아직 편성 전이어도). 없으면 null
    prev_range: AiDailyRange | None = None
    next_range: AiDailyRange | None = None
    source_paragraphs: list[str]
    content: AiDailyDraft
    images: list[AiDailyImage] = Field(default_factory=list)
    topic: str | None = None  # 그날 편성 주제(책갈피 주제 태그 하나), 없으면 null
    work_title: str | None = None  # 원문 책 이름(content_rights.work_title), 권리 행이 없으면 null
    # 오늘 구간 첫 말씀이 들어 있는 원문 청크 번호(chunk_index) — "책에서 읽기"가 그 구간으로 바로 간다. 못 찾으면 null
    start_chunk_index: int | None = None
