"""관리자용 제작 자료. 편성에는 선택 당시의 이미지 키만 복사한다."""

from typing import Annotated, Literal, Self
from uuid import UUID

from pydantic import BaseModel, ConfigDict, StringConstraints, model_validator

from app.core.errors import NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.hero.catalog import SLOTS
from app.modules.hoondok.hero.models import HeroPrompt, HeroSet
from app.modules.hoondok.hero.service import HeroService

ImageKey = Annotated[str, StringConstraints(min_length=1, max_length=36)]
Direction = Annotated[str, StringConstraints(max_length=1000)]


class StudioInput(BaseModel):
    model_config = ConfigDict(
        str_strip_whitespace=True, extra="forbid", from_attributes=True
    )
    title: Annotated[str, StringConstraints(min_length=1, max_length=80)]


class HeroPromptInput(StudioInput):
    method: Literal["guided", "free", "style"] = "guided"
    style: Annotated[str, StringConstraints(min_length=1, max_length=4000)]
    scene: Annotated[str, StringConstraints(max_length=4000)]
    composition: Annotated[str, StringConstraints(max_length=2000)]
    dawn: Direction
    day: Direction
    dusk: Direction
    night: Direction

    @model_validator(mode="after")
    def check_method(self) -> Self:
        directions = (self.composition, self.dawn, self.day, self.dusk, self.night)
        if self.method == "guided":
            if not self.scene or not all(directions):
                raise ValueError("장면, 구도와 네 시간대를 입력해 주세요")
        elif any(directions) or bool(self.scene) != (self.method == "free"):
            raise ValueError(
                "자유 작성에는 요청문을, 화풍 전용에는 화풍만 입력해 주세요"
            )
        return self


class HeroPromptView(HeroPromptInput):
    id: UUID


class HeroSetInput(StudioInput):
    category: Annotated[str, StringConstraints(min_length=1, max_length=32)]
    prompt_id: UUID | None = None
    dawn: ImageKey
    day: ImageKey
    dusk: ImageKey
    night: ImageKey


class HeroSetView(HeroSetInput):
    id: UUID


class HeroStudio(HeroService):
    async def sets(self) -> list[HeroSetView]:
        return [HeroSetView.model_validate(row) for row in await self.repo.sets()]

    async def prompts(self) -> list[HeroPromptView]:
        return [HeroPromptView.model_validate(row) for row in await self.repo.prompts()]

    async def _prompt(self, key: UUID) -> HeroPrompt:
        row = await self.repo.get_prompt(key)
        if row is None:
            raise NotFoundError("프롬프트를 찾을 수 없습니다")
        return row

    async def _set(self, key: UUID) -> HeroSet:
        row = await self.repo.get_set(key)
        if row is None:
            raise NotFoundError("이미지 세트를 찾을 수 없습니다")
        return row

    async def save_prompt(
        self,
        data: HeroPromptInput,
        audit: AdminService,
        actor: UUID,
        key: UUID | None = None,
    ) -> HeroPromptView:
        item = (
            (await self._prompt(key)).sqlmodel_update(data.model_dump())
            if key
            else HeroPrompt.model_validate(data)
        )
        await self.repo.save(item)
        result = HeroPromptView.model_validate(item)
        # 프롬프트 본문은 감사 로그에 복제하지 않는다.
        await audit.log_audit(
            actor,
            "hero.prompt.update" if key else "hero.prompt.create",
            "hoondok_hero_prompts",
            item.id,
            {"title": item.title},
        )
        return result

    async def save_set(
        self,
        data: HeroSetInput,
        audit: AdminService,
        actor: UUID,
        key: UUID | None = None,
    ) -> HeroSetView:
        if data.prompt_id:
            await self._prompt(data.prompt_id)
        for slot in SLOTS:
            await self.validate_image(getattr(data, slot))
        item = (
            (await self._set(key)).sqlmodel_update(data.model_dump())
            if key
            else HeroSet.model_validate(data)
        )
        await self.repo.save(item)
        result = HeroSetView.model_validate(item)
        await audit.log_audit(
            actor,
            "hero.set.update" if key else "hero.set.create",
            "hoondok_hero_sets",
            item.id,
            data.model_dump(mode="json"),
        )
        return result

    async def delete_prompt(self, key: UUID, audit: AdminService, actor: UUID) -> None:
        item = await self._prompt(key)
        await self.repo.delete(item)
        await audit.log_audit(
            actor,
            "hero.prompt.delete",
            "hoondok_hero_prompts",
            key,
            {"title": item.title},
        )

    async def delete_set(self, key: UUID, audit: AdminService, actor: UUID) -> None:
        item = await self._set(key)
        await self.repo.delete(item)
        await audit.log_audit(
            actor, "hero.set.delete", "hoondok_hero_sets", key, {"title": item.title}
        )
