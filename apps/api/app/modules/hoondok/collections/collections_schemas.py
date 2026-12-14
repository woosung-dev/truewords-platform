"""나만의 모음 계약 (API-HD-100~106, ENT-HD-031·032). 개수는 모음마다 담긴 장수만 주고 합계·순위는 두지 않는다."""

import uuid

from pydantic import BaseModel, Field, field_validator

from app.modules.hoondok.cards.cards_schemas import CardReceiptItem

COLLECTION_NAME_MAX = 20  # 시안에서 가장 긴 이름("가족에게 들려주고 싶은 말씀")이 15자
DEFAULT_COLLECTION_NAME = "다시 읽고 싶은 말씀"
COLLECTION_COVERS_MAX = 3  # 목록 미리보기에 겹쳐 보이는 책 표지 수


class CollectionNameInput(BaseModel):
    """API-HD-101·103 본문. 앞뒤 공백을 지운 뒤 1~20자. 같은 이름도 허용한다."""

    name: str = Field(min_length=1, max_length=COLLECTION_NAME_MAX)

    @field_validator("name", mode="before")
    @classmethod
    def _strip_name(cls, value: object) -> object:
        return value.strip() if isinstance(value, str) else value


class CollectionCover(BaseModel):
    """목록 미리보기 표지 한 장 — 웹이 work_title 로 책 색을 정한다."""

    card_id: uuid.UUID
    work_title: str


class CollectionSummary(BaseModel):
    """모음 한 줄. card_count 는 지금 공개 중인 담긴 책갈피 수, covers 는 최근 담은 것부터 최대 3장."""

    id: uuid.UUID
    name: str
    is_default: bool
    card_count: int
    covers: list[CollectionCover]


class CollectionListResponse(BaseModel):
    """API-HD-100. 기본 모음이 맨 위, 나머지는 최근 만든 것 먼저."""

    items: list[CollectionSummary]


class CollectionDetail(BaseModel):
    """API-HD-102. items 는 최근 담은 것 먼저(공개가 내려간 카드는 뺀다)."""

    id: uuid.UUID
    name: str
    is_default: bool
    card_count: int
    items: list[CardReceiptItem]


class CardCollectionsInput(BaseModel):
    """API-HD-105 본문 — 이 책갈피가 속할 모음 전부. 빠진 모음에서는 빠진다(빈 배열이면 모든 모음에서 뺀다)."""

    collection_ids: list[uuid.UUID]


class CardCollectionsResponse(BaseModel):
    card_id: uuid.UUID
    collection_ids: list[uuid.UUID]
