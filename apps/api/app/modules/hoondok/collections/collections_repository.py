"""나만의 모음 Repository (ENT-HD-031·032). AsyncSession 은 여기만 보유한다."""

import uuid
from typing import Literal

from sqlalchemy import ColumnElement, delete, func
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.modules.hoondok.models import CardCollection, CardCollectionItem, CardReceipt

# 담을 대상 — ("bookmark", 책갈피 id) 또는 ("meditation", 네 단계 훈독 기록 id)
ItemTarget = tuple[Literal["bookmark", "meditation"], uuid.UUID]


def _is(target: ItemTarget) -> ColumnElement[bool]:
    kind, target_id = target
    column = CardCollectionItem.card_id if kind == "bookmark" else CardCollectionItem.meditation_record_id
    return col(column) == target_id


def new_item(collection_id: uuid.UUID, user_id: uuid.UUID, target: ItemTarget) -> CardCollectionItem:
    kind, target_id = target
    if kind == "bookmark":
        return CardCollectionItem(collection_id=collection_id, user_id=user_id, card_id=target_id)
    return CardCollectionItem(collection_id=collection_id, user_id=user_id, meditation_record_id=target_id)


class CardCollectionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # --- 모음 (ENT-HD-031) ----------------------------------------------------

    async def list_for_user(self, user_id: uuid.UUID) -> list[CardCollection]:
        """기본 모음 먼저, 나머지는 최근 만든 것 먼저."""
        q = (
            select(CardCollection)
            .where(CardCollection.user_id == user_id)
            .order_by(
                col(CardCollection.is_default).desc(),
                col(CardCollection.created_at).desc(),
                col(CardCollection.id),
            )
        )
        return list((await self.session.execute(q)).scalars().all())

    async def get(self, user_id: uuid.UUID, collection_id: uuid.UUID) -> CardCollection | None:
        """본인 모음만."""
        q = select(CardCollection).where(CardCollection.id == collection_id, CardCollection.user_id == user_id)
        return (await self.session.execute(q)).scalar_one_or_none()

    async def get_default(self, user_id: uuid.UUID) -> CardCollection | None:
        q = select(CardCollection).where(CardCollection.user_id == user_id, col(CardCollection.is_default).is_(True))
        return (await self.session.execute(q)).scalar_one_or_none()

    async def owned_ids(self, user_id: uuid.UUID, collection_ids: set[uuid.UUID]) -> set[uuid.UUID]:
        if not collection_ids:
            return set()
        q = select(CardCollection.id).where(
            CardCollection.user_id == user_id, col(CardCollection.id).in_(collection_ids)
        )
        return set((await self.session.execute(q)).scalars().all())

    async def save(self, collection: CardCollection) -> CardCollection:
        """커밋 실패(IntegrityError 포함)는 롤백 뒤 그대로 올린다."""
        self.session.add(collection)
        try:
            await self.session.commit()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(collection)
        return collection

    async def delete(self, collection: CardCollection) -> None:
        # SQLite 테스트·소프트 삭제 경로에서는 FK CASCADE 가 돌지 않을 수 있어 항목을 먼저 지운다.
        await self.session.execute(
            delete(CardCollectionItem).where(col(CardCollectionItem.collection_id) == collection.id)
        )
        await self.session.execute(delete(CardCollection).where(col(CardCollection.id) == collection.id))
        await self.session.commit()

    # --- 담은 카드 (ENT-HD-032) — 책갈피(card_id) 또는 남긴 훈독 카드(meditation_record_id) -------------

    async def items_for_user(
        self, user_id: uuid.UUID, collection_id: uuid.UUID | None = None
    ) -> list[CardCollectionItem]:
        """두 종류 항목 모두, 최근 담은 것 먼저. 카드 공개 여부는 서비스가 거른다."""
        q = select(CardCollectionItem).where(CardCollectionItem.user_id == user_id)
        if collection_id is not None:
            q = q.where(CardCollectionItem.collection_id == collection_id)
        q = q.order_by(col(CardCollectionItem.created_at).desc(), col(CardCollectionItem.id).desc())
        return list((await self.session.execute(q)).scalars().all())

    async def count_items(self, user_id: uuid.UUID) -> int:
        q = select(func.count()).select_from(CardCollectionItem).where(col(CardCollectionItem.user_id) == user_id)
        return (await self.session.execute(q)).scalar_one()

    async def has_receipt(self, user_id: uuid.UUID, card_id: uuid.UUID) -> bool:
        """본인이 받은 책갈피인지(card_receipts)."""
        q = select(CardReceipt.id).where(CardReceipt.user_id == user_id, CardReceipt.card_id == card_id)
        return (await self.session.execute(q)).first() is not None

    async def collection_ids_for(self, user_id: uuid.UUID, target: ItemTarget) -> set[uuid.UUID]:
        q = select(CardCollectionItem.collection_id).where(CardCollectionItem.user_id == user_id, _is(target))
        return set((await self.session.execute(q)).scalars().all())

    def add_item(self, item: CardCollectionItem) -> None:
        self.session.add(item)

    async def remove_items(self, user_id: uuid.UUID, target: ItemTarget, collection_ids: set[uuid.UUID]) -> None:
        """커밋하지 않는다."""
        if not collection_ids:
            return
        await self.session.execute(
            delete(CardCollectionItem).where(
                col(CardCollectionItem.user_id) == user_id,
                _is(target),
                col(CardCollectionItem.collection_id).in_(collection_ids),
            )
        )

    async def commit(self) -> None:
        await self.session.commit()

    async def rollback(self) -> None:
        await self.session.rollback()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """계정 삭제(API-HD-011)의 일부 — 커밋하지 않는다. 항목을 먼저 지우고 모음을 지운다(FK)."""
        await self.session.execute(delete(CardCollectionItem).where(col(CardCollectionItem.user_id) == user_id))
        await self.session.execute(delete(CardCollection).where(col(CardCollection.user_id) == user_id))
