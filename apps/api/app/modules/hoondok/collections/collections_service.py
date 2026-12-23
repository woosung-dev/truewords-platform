"""나만의 모음 (API-HD-100~106·111·112, ENT-HD-031·032).

모음은 본인만 본다(공유·공개 없음). 모음 이름은 본인 글이라 로그·예외 메시지에 넣지 않는다.
담긴 책갈피의 공개 여부·원문 권리는 책갈피 모듈의 내 책갈피 목록(API-HD-051)을, 남긴 훈독 카드는
네 단계 훈독 모듈의 남긴 카드 목록(API-HD-108)을 그대로 따른다 — 장수·미리보기·상세가 같은 거름을 쓴다.
"""

import uuid
from datetime import datetime

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.hoondok.cards.cards_schemas import CardReceiptItem
from app.modules.hoondok.cards.cards_service import CardService
from app.modules.hoondok.collections.collections_repository import CardCollectionRepository, ItemTarget, new_item
from app.modules.hoondok.collections.collections_schemas import (
    COLLECTION_COVERS_MAX,
    DEFAULT_COLLECTION_NAME,
    CardCollectionsResponse,
    CollectionCardItem,
    CollectionCover,
    CollectionDetail,
    CollectionListResponse,
    CollectionMeditationItem,
    CollectionNameInput,
    CollectionSummary,
    MeditationCardCollectionsResponse,
)
from app.modules.hoondok.meditate_record.record_schemas import MeditationCard
from app.modules.hoondok.meditate_record.record_service import MeditationRecordService
from app.modules.hoondok.models import CardCollection, CardCollectionItem

NOT_FOUND = "모음을 찾을 수 없어요"
# 계정당 모음 수(기본 모음 포함)와 담은 카드 합계. 목록이 담긴 항목을 모두 읽으므로 끝없이 늘지 않게 한다.
MAX_COLLECTIONS = 100
MAX_COLLECTED_ITEMS = 3000  # 하루 1장씩 8년 분량


def _receipt(item: CardReceiptItem) -> CardReceiptItem:
    # 내 책갈피 목록 한 줄(collection_ids 포함)에서 CardReceiptItem 모양만 남긴다.
    return CardReceiptItem(card=item.card, received_on=item.received_on, shared_at=item.shared_at)


# 모음 항목 한 줄 — 담은 시각 최근 순으로 섞어 쓴다
Entry = CollectionCardItem | CollectionMeditationItem


class CardCollectionService:
    def __init__(
        self, repo: CardCollectionRepository, cards: CardService, meditations: MeditationRecordService
    ) -> None:
        self.repo = repo
        self.cards = cards
        self.meditations = meditations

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

    async def _entries(
        self, user_id: uuid.UUID, collection_id: uuid.UUID | None = None
    ) -> dict[uuid.UUID, list[Entry]]:
        """모음마다 지금 보이는 항목(최근 담은 것 먼저). 책갈피는 공개 중인 것, 훈독 카드는 원문을 보여도 되는 것만."""
        bookmarks = {item.card.id: _receipt(item) for item in (await self.cards.my_cards(user_id, False)).items}
        meditations = {c.record_id: c for c in (await self.meditations.cards(user_id)).items}
        out: dict[uuid.UUID, list[Entry]] = {}
        for item in await self.repo.items_for_user(user_id, collection_id):  # 최근 담은 것 먼저
            entry = _entry(item, bookmarks, meditations)
            if entry is not None:
                out.setdefault(item.collection_id, []).append(entry)
        return out

    # --- API-HD-100~104 모음 -------------------------------------------------

    async def list_collections(self, user_id: uuid.UUID) -> CollectionListResponse:
        await self.ensure_default(user_id)
        collections = await self.repo.list_for_user(user_id)
        entries = await self._entries(user_id)
        return CollectionListResponse(items=[_summary(c, entries.get(c.id, [])) for c in collections])

    async def create(self, user_id: uuid.UUID, data: CollectionNameInput) -> CollectionSummary:
        if len(await self.repo.list_for_user(user_id)) >= MAX_COLLECTIONS:
            raise ConflictError(f"모음은 {MAX_COLLECTIONS}개까지 만들 수 있어요")
        collection = await self.repo.save(CardCollection(user_id=user_id, name=data.name))
        return _summary(collection, [])

    async def rename(
        self, user_id: uuid.UUID, collection_id: uuid.UUID, data: CollectionNameInput
    ) -> CollectionSummary:
        """기본 모음도 이름을 바꿀 수 있다."""
        collection = await self._owned(user_id, collection_id)
        collection.name = data.name
        collection.updated_at = utcnow()
        saved = await self.repo.save(collection)
        return _summary(saved, (await self._entries(user_id, saved.id)).get(saved.id, []))

    async def delete(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> None:
        """담긴 항목도 함께 지운다. 책갈피(card_receipts)는 그대로다. 기본 모음은 지우지 않는다(409)."""
        collection = await self._owned(user_id, collection_id)
        if collection.is_default:
            raise ConflictError("기본 모음은 지울 수 없어요")
        await self.repo.delete(collection)

    async def detail(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> CollectionDetail:
        collection = await self._owned(user_id, collection_id)
        entries = (await self._entries(user_id, collection.id)).get(collection.id, [])
        return CollectionDetail(
            id=collection.id,
            name=collection.name,
            is_default=collection.is_default,
            card_count=len(entries),
            items=[e for e in entries if isinstance(e, CollectionCardItem)],
            meditation_items=[e for e in entries if isinstance(e, CollectionMeditationItem)],
        )

    # --- API-HD-105·106·111·112 담기·빼기 --------------------------------------

    async def set_card_collections(
        self, user_id: uuid.UUID, card_id: uuid.UUID, collection_ids: list[uuid.UUID]
    ) -> CardCollectionsResponse:
        """이 책갈피가 속할 모음을 한 번에 정한다(멱등). 422 받지 않은 책갈피 → 404 남의·없는 모음 순으로 검사한다."""
        if not await self.repo.has_receipt(user_id, card_id):
            raise InvalidError("받은 말씀 카드만 모음에 담을 수 있어요")
        wanted = await self._set(user_id, ("bookmark", card_id), collection_ids)
        return CardCollectionsResponse(card_id=card_id, collection_ids=wanted)

    async def set_meditation_collections(
        self, user_id: uuid.UUID, record_id: uuid.UUID, collection_ids: list[uuid.UUID]
    ) -> MeditationCardCollectionsResponse:
        """API-HD-111 남긴 훈독 카드가 속할 모음을 한 번에 정한다(멱등). 422 남기지 않은·보이지 않는 카드 → 404 모음."""
        if not any(c.record_id == record_id for c in (await self.meditations.cards(user_id)).items):
            raise InvalidError("남긴 훈독 카드만 모음에 담을 수 있어요")
        wanted = await self._set(user_id, ("meditation", record_id), collection_ids)
        return MeditationCardCollectionsResponse(record_id=record_id, collection_ids=wanted)

    async def _set(self, user_id: uuid.UUID, target: ItemTarget, collection_ids: list[uuid.UUID]) -> list[uuid.UUID]:
        """이미 담긴 항목은 그대로 두어 담은 시각을 지킨다. 기본 모음이 없으면 만든다."""
        await self.ensure_default(user_id)
        wanted = list(dict.fromkeys(collection_ids))  # 중복은 한 번으로, 보낸 순서 유지
        if await self.repo.owned_ids(user_id, set(wanted)) != set(wanted):
            raise NotFoundError(NOT_FOUND)
        try:
            await self._apply(user_id, target, set(wanted))
        except IntegrityError:
            # 같은 카드를 동시에 담아 unique 에 걸렸다 — 되돌리고 한 번만 다시(이번엔 차이가 없거나 줄어든다).
            await self.repo.rollback()
            await self._apply(user_id, target, set(wanted))
        return wanted

    async def _apply(self, user_id: uuid.UUID, target: ItemTarget, wanted: set[uuid.UUID]) -> None:
        current = await self.repo.collection_ids_for(user_id, target)
        added = len(wanted - current) - len(current - wanted)
        if added > 0 and await self.repo.count_items(user_id) + added > MAX_COLLECTED_ITEMS:
            raise ConflictError(f"모음에 담은 카드는 모두 합쳐 {MAX_COLLECTED_ITEMS:,}장까지예요")
        await self.repo.remove_items(user_id, target, current - wanted)
        for collection_id in wanted - current:
            self.repo.add_item(new_item(collection_id, user_id, target))
        await self.repo.commit()

    async def remove_card(self, user_id: uuid.UUID, collection_id: uuid.UUID, card_id: uuid.UUID) -> None:
        """모음에서 한 장 빼기(없어도 성공). 책갈피는 책장에 그대로 남는다."""
        await self._remove(user_id, collection_id, ("bookmark", card_id))

    async def remove_meditation_card(self, user_id: uuid.UUID, collection_id: uuid.UUID, record_id: uuid.UUID) -> None:
        """API-HD-112 모음에서 훈독 카드 한 장 빼기(없어도 성공). 카드는 내 카드에 그대로 남는다."""
        await self._remove(user_id, collection_id, ("meditation", record_id))

    async def _remove(self, user_id: uuid.UUID, collection_id: uuid.UUID, target: ItemTarget) -> None:
        await self._owned(user_id, collection_id)
        await self.repo.remove_items(user_id, target, {collection_id})
        await self.repo.commit()


def _entry(
    item: CardCollectionItem,
    bookmarks: dict[uuid.UUID, CardReceiptItem],
    meditations: dict[uuid.UUID, MeditationCard],
) -> Entry | None:
    added_at: datetime = item.created_at
    if item.card_id is not None and item.card_id in bookmarks:
        return CollectionCardItem(**bookmarks[item.card_id].model_dump(), kind="bookmark", added_at=added_at)
    if item.meditation_record_id is not None and item.meditation_record_id in meditations:
        return CollectionMeditationItem(
            kind="meditation", added_at=added_at, card=meditations[item.meditation_record_id]
        )
    return None


def _summary(collection: CardCollection, entries: list[Entry]) -> CollectionSummary:
    covers = [
        CollectionCover(card_id=e.card.id, work_title=e.card.work_title, kind="bookmark")
        if isinstance(e, CollectionCardItem)
        else CollectionCover(card_id=e.card.record_id, work_title=e.card.work_title, kind="meditation")
        for e in entries[:COLLECTION_COVERS_MAX]
    ]
    return CollectionSummary(
        id=collection.id,
        name=collection.name,
        is_default=collection.is_default,
        card_count=len(entries),
        covers=covers,
    )
