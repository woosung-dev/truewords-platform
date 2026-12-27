"""낭독 제외 항목 관리 계약 (API-HD-157~164)."""

import uuid
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints

ItemName = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=20)]
Pattern = Annotated[str, StringConstraints(min_length=1, max_length=500)]
Volume = Annotated[str, StringConstraints(min_length=1, max_length=512)]


class VoiceSkipItemResponse(BaseModel):
    id: uuid.UUID
    name: str
    patterns: list[str]
    # 처음부터 있던 항목. 고칠 수는 있어도 지울 수 없다.
    is_builtin: bool


class VoiceSkipBook(BaseModel):
    """원문을 공개한 책 한 권과 그 책이 읽지 않는 항목."""

    volume: str
    title: str
    series: str | None
    skip_item_ids: list[uuid.UUID]


class VoiceSkipOverview(BaseModel):
    """API-HD-157. 정규식을 돌리지 않아 바로 온다 — 개수는 158·159 가 따로 센다."""

    items: list[VoiceSkipItemResponse]
    books: list[VoiceSkipBook]


class SkipSnippet(BaseModel):
    """찾은 곳 하나와 앞뒤 글. 문단이 바뀌면 줄바꿈이 들어 있다."""

    before: str
    skipped: str
    after: str


class VoiceSkipCount(BaseModel):
    item_id: uuid.UUID
    count: int


class VoiceSkipCounts(BaseModel):
    """API-HD-158. 공개한 책 전체에서 항목마다 찾은 곳."""

    items: list[VoiceSkipCount]


class VoiceSkipBookItem(VoiceSkipCount):
    example: SkipSnippet | None


class VoiceSkipBookItems(BaseModel):
    """API-HD-159. 책 한 권에서 항목마다 찾은 곳과 예문 하나."""

    items: list[VoiceSkipBookItem]


class VoiceSkipBookWrite(BaseModel):
    """API-HD-160. 보낸 목록으로 통째로 바꾼다. 빈 목록이면 모두 읽는다."""

    model_config = ConfigDict(extra="forbid")

    volume: Volume
    skip_item_ids: list[uuid.UUID] = Field(max_length=100)


class VoiceSkipItemWrite(BaseModel):
    """API-HD-161·162."""

    model_config = ConfigDict(extra="forbid")

    name: ItemName
    patterns: list[Pattern] = Field(min_length=1, max_length=20)


class VoiceSkipPreviewInput(BaseModel):
    """API-HD-164. `item_id` 를 보내면 지금 저장된 식과 견준다. 없으면 새 항목이다."""

    model_config = ConfigDict(extra="forbid")

    item_id: uuid.UUID | None = None
    patterns: list[Pattern] = Field(min_length=1, max_length=20)


class PatternPreview(BaseModel):
    count: int = 0
    example: SkipSnippet | None = None
    # invalid = 문법 오류, too_broad = 너무 많이 잡거나 오래 걸린다. 둘 다 저장할 수 없다.
    error: Literal["invalid", "too_broad"] | None = None


class PreviewBook(BaseModel):
    """이 책에서 새로 찾은 곳과 더는 찾지 않는 곳. 이 항목을 안 읽는 책이면 저장하는 순간 소리가 달라진다."""

    volume: str
    title: str
    is_skipping: bool
    added: int
    removed: int
    # 새로 찾은 글자가 본문에서 차지하는 비율(%). 식이 너무 넓은지 알리는 데 쓴다.
    added_percent: int
    added_examples: list[SkipSnippet]
    removed_examples: list[SkipSnippet]


class VoiceSkipPreview(BaseModel):
    patterns: list[PatternPreview]  # 보낸 순서대로
    # 달라지는 책만. 쓸 수 없는 식이 하나라도 있으면 비어 있다.
    books: list[PreviewBook]
