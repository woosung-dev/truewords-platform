from uuid import UUID

from sqlalchemy import delete, insert
from sqlalchemy import select as sa_select
from sqlmodel import col, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.hero.models import (
    HeroOverride,
    HeroPrompt,
    HeroSet,
    HeroUpload,
    hero_focus,
)


class HeroRepository:
    def __init__(self, session: AsyncSession):
        self.session = session

    async def release(self) -> None:
        """읽기를 끝내 커넥션을 돌려준다 — 파일을 다 보낼 때까지 쥐면 느린 수신자 십여 명이 풀을 비운다."""
        await self.session.commit()

    async def library(self) -> list[tuple[UUID, str, str]]:
        rows = await self.session.execute(
            select(HeroUpload.id, HeroUpload.category, HeroUpload.title).order_by(
                col(HeroUpload.category), col(HeroUpload.title)
            )
        )
        return [(i, c, t) for i, c, t in rows]

    async def upload(self, image: HeroUpload) -> None:
        self.session.add(image)
        await self.session.flush()

    async def content(self, key: UUID, *, public: bool) -> bytes | None:
        query = select(HeroUpload.content).where(HeroUpload.id == key)
        if public:
            query = query.where(select(HeroOverride).where(HeroOverride.image == str(key)).exists())
        return await self.session.scalar(query)

    async def exists(self, key: UUID) -> bool:
        return await self.session.scalar(select(HeroUpload.id).where(HeroUpload.id == key)) is not None

    async def overrides(self, scopes: set[str]) -> dict[tuple[str, str], str]:
        rows = await self.session.scalars(select(HeroOverride).where(col(HeroOverride.scope).in_(scopes)))
        return {(r.scope, r.slot): r.image for r in rows}

    async def assign(self, scope: str, slot: str, image: str | None) -> None:
        if image is None:
            old = await self.session.get(HeroOverride, (scope, slot))
            if old:
                await self.session.delete(old)
        else:
            await self.session.merge(HeroOverride(scope=scope, slot=slot, image=image))
        await self.session.flush()

    async def focus(self) -> dict[str, int]:
        return {image: y for image, y in await self.session.execute(sa_select(hero_focus.c.image, hero_focus.c.y))}

    async def set_focus(self, image: str, y: int) -> None:
        await self.session.execute(delete(hero_focus).where(hero_focus.c.image == image))
        await self.session.execute(insert(hero_focus).values(image=image, y=y))

    async def sets(self) -> list[HeroSet]:
        rows = await self.session.scalars(
            select(HeroSet).order_by(col(HeroSet.category), col(HeroSet.title), col(HeroSet.id))
        )
        return list(rows)

    async def prompts(self) -> list[HeroPrompt]:
        rows = await self.session.scalars(select(HeroPrompt).order_by(col(HeroPrompt.title), col(HeroPrompt.id)))
        return list(rows)

    async def get_set(self, key: UUID) -> HeroSet | None:
        return await self.session.get(HeroSet, key, with_for_update=True)

    async def get_prompt(self, key: UUID) -> HeroPrompt | None:
        return await self.session.get(HeroPrompt, key, with_for_update=True)

    async def save(self, item: HeroSet | HeroPrompt) -> None:
        self.session.add(item)
        await self.session.flush()

    async def delete(self, item: HeroSet | HeroPrompt) -> None:
        await self.session.delete(item)
        await self.session.flush()
