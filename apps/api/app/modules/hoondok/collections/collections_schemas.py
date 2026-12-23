"""나만의 모음 계약 (API-HD-100~106·111·112, ENT-HD-031·032). 개수는 모음마다 담긴 장수만 주고 합계·순위는 두지 않는다.

모음에는 책갈피(bookmark)와 남긴 훈독 카드(meditation) 두 종류가 담긴다. 기존 책갈피 응답 모양은 필드 추가만 한다.
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, FailFast, Field, field_validator

from app.modules.hoondok.cards.cards_schemas import CardReceiptItem
from app.modules.hoondok.meditate_record.record_schemas import MeditationCard

CollectionItemKind = Literal["bookmark", "meditation"]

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
    """목록 미리보기 표지 한 장 — 웹이 work_title 로 책 색을 정한다.

    card_id 는 kind=bookmark 면 책갈피 id, kind=meditation 이면 남긴 훈독 카드의 record_id 다.
    """

    card_id: uuid.UUID
    work_title: str
    kind: CollectionItemKind


class CollectionSummary(BaseModel):
    """모음 한 줄. card_count 는 지금 보이는 담긴 카드 수(책갈피 + 훈독 카드), covers 는 최근 담은 것부터 최대 3장."""

    id: uuid.UUID
    name: str
    is_default: bool
    card_count: int
    covers: list[CollectionCover]


class CollectionListResponse(BaseModel):
    """API-HD-100. 기본 모음이 맨 위, 나머지는 최근 만든 것 먼저."""

    items: list[CollectionSummary]


class CollectionCardItem(CardReceiptItem):
    """API-HD-102 책갈피 항목 — CardReceiptItem 에 종류·담은 시각을 더한다."""

    kind: Literal["bookmark"]
    added_at: datetime  # 모음에 담은 시각 — 훈독 카드 항목과 섞어 정렬할 때 쓴다


class CollectionMeditationItem(BaseModel):
    """API-HD-102 남긴 훈독 카드 항목."""

    kind: Literal["meditation"]
    added_at: datetime
    card: MeditationCard


class CollectionDetail(BaseModel):
    """API-HD-102. items(책갈피)·meditation_items(훈독 카드) 모두 최근 담은 것 먼저. 보이지 않는 카드는 뺀다.

    card_count = len(items) + len(meditation_items). 두 목록을 한 줄로 그릴 때는 added_at 내림차순으로 섞는다.
    """

    id: uuid.UUID
    name: str
    is_default: bool
    card_count: int
    items: list[CollectionCardItem]
    meditation_items: list[CollectionMeditationItem]


class CardCollectionsInput(BaseModel):
    """API-HD-105 본문 — 이 책갈피가 속할 모음 전부. 빠진 모음에서는 빠진다(빈 배열이면 모든 모음에서 뺀다)."""

    # 첫 오류에서 멈춘다 — 잘못된 값 수만 개마다 오류를 만들면 워커가 멈춘다
    collection_ids: Annotated[list[uuid.UUID], FailFast()]


class CardCollectionsResponse(BaseModel):
    card_id: uuid.UUID
    collection_ids: list[uuid.UUID]


class MeditationCardCollectionsResponse(BaseModel):
    """API-HD-111. 본문은 CardCollectionsInput 과 같다."""

    record_id: uuid.UUID
    collection_ids: list[uuid.UUID]
