"""나만의 모음 (API-HD-100~106, ENT-HD-031·032).

모음은 본인만 본다(공유·공개 없음). 모음 이름은 본인 글이라 로그·예외 메시지에 넣지 않는다.
담긴 책갈피의 공개 여부·원문 권리는 책갈피 모듈의 내 책갈피 목록(API-HD-051)을 그대로 따른다.
"""

import uuid

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.hoondok.cards.cards_schemas import CardReceiptItem
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository
from app.modules.hoondok.collections.collections_schemas import (
    COLLECTION_COVERS_MAX,
    DEFAULT_COLLECTION_NAME,
    CardCollectionsResponse,
    CollectionCover,
    CollectionDetail,
    CollectionListResponse,
    CollectionNameInput,
    CollectionSummary,
)
from app.modules.hoondok.models import CardCollection, CardCollectionItem

NOT_FOUND = "모음을 찾을 수 없어요"


def _receipt(item: CardReceiptItem) -> CardReceiptItem:
    # 내 책갈피 목록 한 줄(collection_ids 포함)에서 CardReceiptItem 모양만 남긴다.
    return CardReceiptItem(card=item.card, received_on=item.received_on, shared_at=item.shared_at)


class CardCollectionService:
    def __init__(self, repo: CardCollectionRepository, cards: CardService) -> None:
        self.repo = repo
        self.cards = cards

    async def ensure_default(self, user_id: uuid.UUID) -> CardCollection:
        """기본 모음("다시 읽고 싶은 말씀")을 돌려준다. 없으면 만든다 — 목록(API-HD-100)과 담기(API-HD-105)가 함께 쓴다.

        동시 요청이 먼저 만들어 부분 unique 인덱스에 걸리면 다시 읽는다.
        """
        existing = await self.repo.get_default(user_id)
        if existing is not None:
            return existing
        try:
            return await self.repo.save(CardCollection(user_id=user_id, name=DEFAULT_COLLECTION_NAME, is_default=True))
        except IntegrityError:
            again = await self.repo.get_default(user_id)
            if again is None:
                raise
            return again

    async def _owned(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> CardCollection:
        collection = await self.repo.get(user_id, collection_id)
        if collection is None:
            raise NotFoundError(NOT_FOUND)
        return collection

    async def _visible_cards(self, user_id: uuid.UUID) -> dict[uuid.UUID, CardReceiptItem]:
        """지금 공개 중인 내 책갈피(card_id → 한 줄)."""
        return {item.card.id: _receipt(item) for item in (await self.cards.my_cards(user_id, False)).items}

    # --- API-HD-100~104 모음 -------------------------------------------------

    async def list_collections(self, user_id: uuid.UUID) -> CollectionListResponse:
        await self.ensure_default(user_id)
        collections = await self.repo.list_for_user(user_id)
        visible = await self._visible_cards(user_id)
        by_collection: dict[uuid.UUID, list[CardReceiptItem]] = {}
        for item in await self.repo.items_for_user(user_id):  # 최근 담은 것 먼저
            if item.card_id is not None and item.card_id in visible:
                by_collection.setdefault(item.collection_id, []).append(visible[item.card_id])
        return CollectionListResponse(
            items=[_summary(c, by_collection.get(c.id, [])) for c in collections]
        )

    async def create(self, user_id: uuid.UUID, data: CollectionNameInput) -> CollectionSummary:
        collection = await self.repo.save(CardCollection(user_id=user_id, name=data.name))
        return _summary(collection, [])

    async def rename(self, user_id: uuid.UUID, collection_id: uuid.UUID, data: CollectionNameInput) -> CollectionSummary:
        """기본 모음도 이름을 바꿀 수 있다."""
        collection = await self._owned(user_id, collection_id)
        collection.name = data.name
        collection.updated_at = utcnow()
        saved = await self.repo.save(collection)
        return _summary(saved, await self._cards_in(user_id, saved.id))

    async def delete(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> None:
        """담긴 항목도 함께 지운다. 책갈피(card_receipts)는 그대로다. 기본 모음은 지우지 않는다(409)."""
        collection = await self._owned(user_id, collection_id)
        if collection.is_default:
            raise ConflictError("기본 모음은 지울 수 없어요")
        await self.repo.delete(collection)

    async def detail(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> CollectionDetail:
        collection = await self._owned(user_id, collection_id)
        cards = await self._cards_in(user_id, collection.id)
        return CollectionDetail(
            id=collection.id, name=collection.name, is_default=collection.is_default, card_count=len(cards), items=cards
        )

    async def _cards_in(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> list[CardReceiptItem]:
        visible = await self._visible_cards(user_id)
        items = await self.repo.items_for_user(user_id, collection_id)
        return [visible[i.card_id] for i in items if i.card_id is not None and i.card_id in visible]

    # --- API-HD-105·106 담기·빼기 ---------------------------------------------

    async def set_card_collections(
        self, user_id: uuid.UUID, card_id: uuid.UUID, collection_ids: list[uuid.UUID]
    ) -> CardCollectionsResponse:
        """이 책갈피가 속할 모음을 한 번에 정한다(멱등). 이미 담긴 항목은 그대로 두어 담은 시각을 지킨다.

        422 받지 않은 책갈피 → 404 남의·없는 모음 순으로 검사한다.
        """
        if not await self.repo.has_receipt(user_id, card_id):
            raise InvalidError("받은 책갈피만 모음에 담을 수 있어요")
        await self.ensure_default(user_id)
        wanted = list(dict.fromkeys(collection_ids))  # 중복은 한 번으로, 보낸 순서 유지
        if await self.repo.owned_ids(user_id, set(wanted)) != set(wanted):
            raise NotFoundError(NOT_FOUND)
        try:
            await self._apply(user_id, card_id, set(wanted))
        except IntegrityError:
            # 같은 책갈피를 동시에 담아 unique 에 걸렸다 — 되돌리고 한 번만 다시(이번엔 차이가 없거나 줄어든다).
            await self.repo.rollback()
            await self._apply(user_id, card_id, set(wanted))
        return CardCollectionsResponse(card_id=card_id, collection_ids=wanted)

    async def _apply(self, user_id: uuid.UUID, card_id: uuid.UUID, wanted: set[uuid.UUID]) -> None:
        current = await self.repo.collection_ids_for_card(user_id, card_id)
        await self.repo.remove_items(user_id, card_id, current - wanted)
        for collection_id in wanted - current:
            self.repo.add_item(CardCollectionItem(collection_id=collection_id, user_id=user_id, card_id=card_id))
        await self.repo.commit()

    async def remove_card(self, user_id: uuid.UUID, collection_id: uuid.UUID, card_id: uuid.UUID) -> None:
        """모음에서 한 장 빼기(없어도 성공). 책갈피는 책장에 그대로 남는다."""
        await self._owned(user_id, collection_id)
        await self.repo.remove_items(user_id, card_id, {collection_id})
        await self.repo.commit()


def _summary(collection: CardCollection, cards: list[CardReceiptItem]) -> CollectionSummary:
    return CollectionSummary(
        id=collection.id,
        name=collection.name,
        is_default=collection.is_default,
        card_count=len(cards),
        covers=[
            CollectionCover(card_id=c.card.id, work_title=c.card.work_title) for c in cards[:COLLECTION_COVERS_MAX]
        ],
    )
