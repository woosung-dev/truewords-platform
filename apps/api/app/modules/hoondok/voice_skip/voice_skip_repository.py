"""낭독 제외 항목·책별 설정 저장소 (ENT-HD-043·044)."""

import uuid
from dataclasses import dataclass

from sqlalchemy import delete, func, insert, update
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.models import ContentRight, voice_skip_items, voice_skip_volumes


@dataclass(frozen=True)
class VoiceSkipItem:
    id: uuid.UUID
    name: str
    patterns: list[str]
    is_builtin: bool


_ITEM = (voice_skip_items.c.id, voice_skip_items.c.name, voice_skip_items.c.patterns, voice_skip_items.c.is_builtin)


class VoiceSkipRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    async def release(self) -> None:
        """읽기를 끝내 커넥션을 돌려준다 — 책 전체를 받아 세는 동안 쥐지 않는다."""
        await self.session.rollback()

    async def patterns_of(self, volume: str) -> list[str]:
        """이 책이 읽지 않는 항목의 정규식 전부. 설정이 없으면 빈 목록."""
        result = await self.session.exec(
            select(voice_skip_items.c.patterns)
            .join(voice_skip_volumes, voice_skip_volumes.c.item_id == voice_skip_items.c.id)
            .where(voice_skip_volumes.c.volume == volume)
            .order_by(voice_skip_items.c.sort_order)
        )
        return [pattern for patterns in result for pattern in patterns]

    async def list_open_rights(self) -> list[ContentRight]:
        """원문을 공개한 책 — 들을 수 있는 책."""
        result = await self.session.exec(select(ContentRight).order_by(col(ContentRight.volume)))
        return [right for right in result if right.allows_full_text]

    async def list_items(self) -> list[VoiceSkipItem]:
        result = await self.session.exec(select(*_ITEM).order_by(voice_skip_items.c.sort_order))
        return [VoiceSkipItem(*row) for row in result]

    async def list_settings(self) -> dict[str, set[uuid.UUID]]:
        """책 → 읽지 않는 항목 id."""
        settings: dict[str, set[uuid.UUID]] = {}
        rows = await self.session.exec(select(voice_skip_volumes.c.volume, voice_skip_volumes.c.item_id))
        for volume, item_id in rows:
            settings.setdefault(volume, set()).add(item_id)
        return settings

    async def replace_settings(self, volume: str, item_ids: set[uuid.UUID]) -> None:
        await self.session.exec(delete(voice_skip_volumes).where(voice_skip_volumes.c.volume == volume))
        if item_ids:
            rows = [{"volume": volume, "item_id": item_id} for item_id in item_ids]
            await self.session.exec(insert(voice_skip_volumes), params=rows)

    async def add_item(self, name: str, patterns: list[str]) -> VoiceSkipItem:
        last = await self.session.scalar(select(func.max(voice_skip_items.c.sort_order)))
        item = VoiceSkipItem(uuid.uuid4(), name, patterns, is_builtin=False)
        await self.session.exec(
            insert(voice_skip_items).values(
                id=item.id,
                name=name,
                patterns=patterns,
                is_builtin=False,
                sort_order=(-1 if last is None else last) + 1,
            )
        )
        return item

    async def update_item(self, item_id: uuid.UUID, name: str, patterns: list[str]) -> None:
        await self.session.exec(
            update(voice_skip_items).where(voice_skip_items.c.id == item_id).values(name=name, patterns=patterns)
        )

    async def delete_item(self, item_id: uuid.UUID) -> None:
        # 책별 설정도 함께 지운다. PostgreSQL 은 ON DELETE CASCADE 가 하지만 SQLite 테스트는 외래 키를 켜지 않는다.
        await self.session.exec(delete(voice_skip_volumes).where(voice_skip_volumes.c.item_id == item_id))
        await self.session.exec(delete(voice_skip_items).where(voice_skip_items.c.id == item_id))
