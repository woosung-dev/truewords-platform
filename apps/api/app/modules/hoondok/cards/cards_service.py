"""오늘의 책갈피 (API-HD-047~052, PLAN-HD-012).

공개 범위는 status=active 카드뿐이다. 외부 공유 권리 게이트(ContentRight)는 두지 않는다(DEC-PWA-024) —
협회가 불허하면 웹 플래그 `NEXT_PUBLIC_HOONDOK_CARDS` 를 끄거나 카드를 retired 로 바꾼다.
"""

import uuid
from collections import Counter
from collections.abc import Callable, Sequence
from datetime import date

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.cards.cards_repository import CardRepository
from app.modules.hoondok.cards.cards_schemas import (
    CardAdminCreate,
    CardAdminItem,
    CardAdminListResponse,
    CardAdminUpdate,
    CardBase,
    CardListResponse,
    CardPublic,
    CardReceiptItem,
    CardShelf,
    MyCardItem,
    MyCardsResponse,
    TodayCardResponse,
)
from app.modules.hoondok.models import CardReceipt, WordCard

PUBLIC_STATUS = "active"
PIN_CONFLICT = "그 날짜에는 이미 고정된 카드가 있어요"


def pick_today_card(cards: Sequence[WordCard], day: date) -> WordCard | None:
    """오늘 카드 결정(순수 함수). 모든 사용자에게 같은 카드다.

    1. active 중 그날 `pinned_on` 인 카드
    2. 없으면 active 풀을 (created_at, id) 로 안정 정렬해 `day.toordinal() % 풀 크기` 번째
    풀이 비면 None. 고정 카드도 다른 날에는 회전 풀에 그대로 들어간다.
    """
    active = [c for c in cards if c.status == PUBLIC_STATUS]
    if not active:
        return None
    for card in active:
        if card.pinned_on == day:
            return card
    pool = sorted(active, key=lambda c: (c.created_at, str(c.id)))
    return pool[day.toordinal() % len(pool)]


def _public(card: WordCard, readable: set[str]) -> CardPublic:
    base = CardBase.model_validate(card, from_attributes=True)
    return CardPublic(**base.model_dump(), can_read_full_text=card.volume in readable)


def _receipt_item(receipt: CardReceipt, card: WordCard, readable: set[str]) -> CardReceiptItem:
    return CardReceiptItem(card=_public(card, readable), received_on=receipt.received_on, shared_at=receipt.shared_at)


class CardService:
    def __init__(self, repo: CardRepository, today_fn: Callable[[], date] = today_kst) -> None:
        self.repo = repo
        self.today_fn = today_fn

    async def today_card(self, day: date) -> WordCard | None:
        """발송기(push_sender)도 쓰는 오늘 카드 조회."""
        return pick_today_card(await self.repo.list_active(), day)

    async def _readable(self, *cards: WordCard) -> set[str]:
        return await self.repo.readable_volumes({card.volume for card in cards})

    # --- API-HD-047·048·054 공개 ---------------------------------------------------

    async def get_today(self) -> TodayCardResponse:
        today = self.today_fn()
        card = await self.today_card(today)
        if card is None:
            return TodayCardResponse(date=today, card=None)
        return TodayCardResponse(date=today, card=_public(card, await self._readable(card)))

    async def list_public(self) -> CardListResponse:
        """API-HD-054 active 카드 전부. 순서는 (created_at, id) 로 고정해 같은 풀이면 같은 응답이다."""
        cards = sorted(await self.repo.list_active(), key=lambda c: (c.created_at, str(c.id)))
        readable = await self._readable(*cards)
        return CardListResponse(items=[_public(c, readable) for c in cards])

    async def _public_card(self, card_id: uuid.UUID) -> WordCard:
        """active 가 아니면(draft·retired·없음) 존재를 알리지 않는 404."""
        card = await self.repo.get(card_id)
        if card is None or card.status != PUBLIC_STATUS:
            raise NotFoundError("카드를 찾을 수 없어요")
        return card

    async def get_card(self, card_id: uuid.UUID) -> CardPublic:
        card = await self._public_card(card_id)
        return _public(card, await self._readable(card))

    async def visible(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, CardPublic]:
        """ids 중 지금 공개된(active) 카드. 내려간 카드는 404 없이 빠진다 — 이번 주 책갈피 읽기용."""
        cards = await self.repo.list_active_in(ids)
        readable = await self._readable(*cards)
        return {card.id: _public(card, readable) for card in cards}

    # --- API-HD-049~051 나의 책갈피 ------------------------------------------

    async def _upsert_receipt(self, user_id: uuid.UUID, card: WordCard, shared: bool) -> CardReceiptItem:
        """멱등 upsert. 동시 요청이 unique 에 걸리면 다시 읽어 같은 결과를 돌려준다."""
        card_id = card.id  # 롤백하면 세션의 객체가 만료된다 — 먼저 꺼내 둔다
        receipt = await self.repo.get_receipt(user_id, card_id)
        if receipt is None:
            receipt = CardReceipt(user_id=user_id, card_id=card_id, received_on=self.today_fn())
        elif not shared or receipt.shared_at is not None:
            return _receipt_item(receipt, card, await self._readable(card))  # 바꿀 것이 없다
        if shared:
            receipt.shared_at = utcnow()
        try:
            saved = await self.repo.save_receipt(receipt)
        except IntegrityError:
            # 같은 사용자의 동시 요청이 먼저 만들었다 — 이제는 행이 있으므로 한 번 더 읽어 같은 결과로 맞춘다.
            if await self.repo.get_receipt(user_id, card_id) is None:
                raise
            return await self._upsert_receipt(user_id, await self._public_card(card_id), shared)
        return _receipt_item(saved, card, await self._readable(card))

    async def receive(self, user_id: uuid.UUID, card_id: uuid.UUID) -> CardReceiptItem:
        return await self._upsert_receipt(user_id, await self._public_card(card_id), shared=False)

    async def mark_shared(self, user_id: uuid.UUID, card_id: uuid.UUID) -> CardReceiptItem:
        """건넴 표시. 받지 않은 카드면 받기도 함께 기록한다. shared_at 은 처음 건넨 시각을 유지한다."""
        return await self._upsert_receipt(user_id, await self._public_card(card_id), shared=True)

    async def my_cards(self, user_id: uuid.UUID, shared_only: bool) -> MyCardsResponse:
        rows = await self.repo.list_receipts(user_id, shared_only)
        counts = Counter(card.work_title for _, card in rows)
        shelves = [
            CardShelf(work_title=title, count=count)
            for title, count in sorted(counts.items(), key=lambda kv: (-kv[1], kv[0]))
        ]
        readable = await self._readable(*(card for _, card in rows))
        in_collections = await self.repo.collection_ids_by_card(user_id)
        items = [
            MyCardItem(**_receipt_item(r, c, readable).model_dump(), collection_ids=in_collections.get(c.id, []))
            for r, c in rows
        ]
        return MyCardsResponse(shelves=shelves, items=items)


class CardAdminService:
    """API-HD-052 풀 관리. 본문은 불변이라 수정은 status·pinned_on 만 받는다."""

    def __init__(self, repo: CardRepository) -> None:
        self.repo = repo

    async def list(self, status_filter: str | None, page: int, page_size: int) -> CardAdminListResponse:
        cards, total = await self.repo.page(status_filter, (page - 1) * page_size, page_size)
        return CardAdminListResponse(
            items=[CardAdminItem.model_validate(c, from_attributes=True) for c in cards],
            total=total,
            page=page,
            page_size=page_size,
        )

    async def _check_pin(self, pinned_on: date | None, card_id: uuid.UUID | None) -> None:
        if pinned_on is None:
            return
        other = await self.repo.get_pinned(pinned_on)
        if other is not None and other.id != card_id:
            raise ConflictError(PIN_CONFLICT)

    async def _save(self, card: WordCard, *, commit: bool = True) -> CardAdminItem:
        try:
            saved = await self.repo.save_card(card, commit=commit)
        except IntegrityError:
            raise ConflictError(PIN_CONFLICT) from None
        return CardAdminItem.model_validate(saved, from_attributes=True)

    async def create(self, data: CardAdminCreate, *, commit: bool = True) -> CardAdminItem:
        await self._check_pin(data.pinned_on, None)
        return await self._save(WordCard(**data.model_dump()), commit=commit)

    async def update(self, card_id: uuid.UUID, data: CardAdminUpdate, *, commit: bool = True) -> CardAdminItem:
        card = await self.repo.get(card_id)
        if card is None:
            raise NotFoundError("카드를 찾을 수 없어요")
        changes = data.model_dump(exclude_unset=True)
        if changes.get("status", card.status) is None:
            raise InvalidError("status 는 비울 수 없어요")
        await self._check_pin(changes.get("pinned_on"), card.id)
        for key, value in changes.items():
            setattr(card, key, value)
        return await self._save(card, commit=commit)

    async def create_with_audit(self, data: CardAdminCreate, audit: AdminService, actor_id: uuid.UUID) -> CardAdminItem:
        created = await self.create(data, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="word_card.create",
            target_table="word_cards",
            target_id=created.id,
            changes=data.model_dump(mode="json"),
        )
        return created

    async def update_with_audit(
        self, card_id: uuid.UUID, data: CardAdminUpdate, audit: AdminService, actor_id: uuid.UUID
    ) -> CardAdminItem:
        updated = await self.update(card_id, data, commit=False)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="word_card.update",
            target_table="word_cards",
            target_id=card_id,
            changes=data.model_dump(exclude_unset=True, mode="json"),
        )
        return updated
