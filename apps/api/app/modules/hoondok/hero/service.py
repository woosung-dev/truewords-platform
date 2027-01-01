import calendar
from datetime import date, datetime, time, timedelta
from io import BytesIO
from typing import Literal
from uuid import NAMESPACE_URL, UUID, uuid4, uuid5

from astral import Observer
from astral.sun import sunrise, sunset
from fastapi.concurrency import run_in_threadpool
from PIL import Image, ImageOps
from pydantic import BaseModel, Field

from app.core.common.clock import DAY_START_HOUR, KST
from app.core.errors import InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.hero.catalog import ART, BUNDLED, SCENES, SLOTS, Slot
from app.modules.hoondok.hero.models import HeroUpload
from app.modules.hoondok.hero.repository import HeroRepository
from app.modules.hoondok.media import read_image

SEOUL = Observer(37.5665, 126.9780)
# 관리자가 아직 정하지 않은 그림의 자리. 하늘을 조금 덜고 아래쪽 주인공을 살린다.
DEFAULT_FOCUS = 78


class HeroImage(BaseModel):
    key: str
    category: str
    title: str
    scene: str | None = None
    slot: Slot | None = None
    focus: int = DEFAULT_FOCUS


class HeroPeriod(BaseModel):
    slot: Slot
    starts_at: datetime
    image: str
    source: Literal["date", "week", "default"]
    default_image: str
    weekly_image: str
    weekly_override: bool
    focus: int


class HeroDay(BaseModel):
    day: date
    quarter: int
    week: int
    sunrise_at: datetime
    sunset_at: datetime
    periods: list[HeroPeriod]


class HeroTarget(BaseModel):
    day: date = Field(ge=date(2000, 1, 1), le=date(2099, 12, 31))
    scope: Literal["date", "week"]


class HeroChange(BaseModel):
    slot: Slot
    image: str | None = Field(max_length=36)


class HeroAssignment(HeroTarget, HeroChange):
    pass


class HeroBatch(HeroTarget):
    changes: list[HeroChange] = Field(min_length=1, max_length=4)


class HeroFocusChange(BaseModel):
    image: str = Field(max_length=36)
    y: int = Field(ge=0, le=100)


class HeroFocusBatch(BaseModel):
    changes: list[HeroFocusChange] = Field(min_length=1, max_length=4)


def week_key(day: date) -> tuple[int, int]:
    return (day.month - 1) // 3 + 1, (day.day - 1) // 7 + 1


def scope_key(day: date) -> str:
    quarter, week = week_key(day)
    return f"Q{quarter}W{week}"


def resolve(day: date, overrides: dict[tuple[str, str], str], focus: dict[str, int]) -> HeroDay:
    quarter, week = week_key(day)
    scene = SCENES[quarter - 1][week - 1][0]
    rise = sunrise(SEOUL, day, KST).replace(second=0, microsecond=0)
    setting = sunset(SEOUL, day, KST).replace(second=0, microsecond=0)
    starts = (
        datetime.combine(day, time(DAY_START_HOUR), KST),
        rise + timedelta(minutes=30),
        setting - timedelta(minutes=30),
        setting + timedelta(hours=1),
    )
    periods = []
    for slot, start in zip(SLOTS, starts, strict=True):
        weekly = overrides.get((scope_key(day), slot))
        daily = overrides.get((day.isoformat(), slot))
        fallback = weekly or f"{scene}-{slot}"
        image = daily or fallback
        periods.append(
            HeroPeriod(
                slot=slot,
                starts_at=start,
                image=image,
                source="date" if daily else "week" if weekly else "default",
                default_image=f"{scene}-{slot}",
                weekly_image=fallback,
                weekly_override=bool(weekly),
                focus=focus.get(image, DEFAULT_FOCUS),
            )
        )
    return HeroDay(
        day=day,
        quarter=quarter,
        week=week,
        sunrise_at=rise,
        sunset_at=setting,
        periods=periods,
    )


def encode(blob: bytes) -> bytes:
    read_image(blob)
    with Image.open(BytesIO(blob)) as source:
        image = ImageOps.exif_transpose(source)
        image.thumbnail((1920, 1280))
        output = BytesIO()
        image.convert("RGB").save(output, "WEBP", quality=86)
        return output.getvalue()


def upload_id(key: str) -> UUID:
    try:
        value = UUID(key)
        if str(value) == key:
            return value
    except ValueError:
        pass
    raise NotFoundError("이미지를 찾을 수 없습니다")


class HeroService:
    def __init__(self, repo: HeroRepository):
        self.repo = repo

    async def schedule(self, day: date, *, month: bool = False) -> list[HeroDay]:
        days = (
            [day.replace(day=n) for n in range(1, calendar.monthrange(day.year, day.month)[1] + 1)] if month else [day]
        )
        rules = await self.repo.overrides({s for d in days for s in (d.isoformat(), scope_key(d))})
        focus = await self.repo.focus()
        return [resolve(d, rules, focus) for d in days]

    async def library(self) -> list[HeroImage]:
        focus = await self.repo.focus()
        uploads = [
            HeroImage(key=str(i), category=c, title=t, focus=focus.get(str(i), DEFAULT_FOCUS))
            for i, c, t in await self.repo.library()
        ]
        return uploads + [
            HeroImage(
                key=k,
                category=name,
                title=label,
                scene=scene,
                slot=slot,
                focus=focus.get(k, DEFAULT_FOCUS),
            )
            for k, (name, label, scene, slot) in BUNDLED.items()
        ]

    async def content(self, key: str, *, public: bool) -> bytes:
        if key in BUNDLED:
            return await run_in_threadpool((ART / f"{key}.webp").read_bytes)
        data = await self.repo.content(upload_id(key), public=public)
        if data is None:
            raise NotFoundError("이미지를 찾을 수 없습니다")
        await self.repo.release()
        return data

    async def upload(self, title: str, category: str, blob: bytes, audit: AdminService, actor: UUID) -> HeroImage:
        if not category.strip() or not title.strip():
            raise InvalidError("이름과 분류를 입력해 주세요")
        key = uuid4()
        item = HeroImage(key=str(key), title=title.strip(), category=category.strip())
        await self.repo.upload(
            HeroUpload(
                id=key,
                category=item.category,
                title=item.title,
                content=await run_in_threadpool(encode, blob),
            )
        )
        await audit.log_audit(actor, "hero.upload", "hoondok_hero_uploads", key, item.model_dump())
        return item

    async def validate_image(self, image: str) -> None:
        if image not in BUNDLED and not await self.repo.exists(upload_id(image)):
            raise NotFoundError("이미지를 찾을 수 없습니다")

    async def assign(self, data: HeroAssignment | HeroBatch, audit: AdminService, actor: UUID) -> None:
        changes = data.changes if isinstance(data, HeroBatch) else [data]
        if len({change.slot for change in changes}) != len(changes):
            raise InvalidError("같은 시간대를 두 번 지정할 수 없습니다")
        for change in changes:
            image = change.image
            if image is not None:
                await self.validate_image(image)

        key = data.day.isoformat() if data.scope == "date" else scope_key(data.day)
        # 편성과 감사 로그는 같은 세션에서 마지막 시간대까지 성공해야 함께 확정한다.
        for index, change in enumerate(changes):
            await self.repo.assign(key, change.slot, change.image)
            await audit.log_audit(
                actor,
                "hero.assign",
                "hoondok_hero_overrides",
                uuid5(NAMESPACE_URL, f"hoondok/hero/{key}/{change.slot}"),
                HeroAssignment(day=data.day, scope=data.scope, slot=change.slot, image=change.image).model_dump(
                    mode="json"
                ),
                commit=index == len(changes) - 1,
            )

    async def set_focus(self, data: HeroFocusBatch, audit: AdminService, actor: UUID) -> None:
        if len({change.image for change in data.changes}) != len(data.changes):
            raise InvalidError("같은 그림을 두 번 지정할 수 없습니다")
        for change in data.changes:
            await self.validate_image(change.image)
        for index, change in enumerate(data.changes):
            await self.repo.set_focus(change.image, change.y)
            await audit.log_audit(
                actor,
                "hero.focus",
                "hoondok_hero_focus",
                uuid5(NAMESPACE_URL, f"hoondok/hero/focus/{change.image}"),
                change.model_dump(),
                commit=index == len(data.changes) - 1,
            )
