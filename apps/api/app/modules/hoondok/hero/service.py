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


class HeroImage(BaseModel):
    key: str
    category: str
    title: str


class HeroPeriod(BaseModel):
    slot: Slot
    starts_at: datetime
    image: str
    source: Literal["date", "week", "default"]
    weekly_image: str
    weekly_override: bool


class HeroDay(BaseModel):
    day: date
    quarter: int
    week: int
    sunrise_at: datetime
    sunset_at: datetime
    periods: list[HeroPeriod]


class HeroAssignment(BaseModel):
    day: date = Field(ge=date(2000, 1, 1), le=date(2099, 12, 31))
    scope: Literal["date", "week"]
    slot: Slot
    image: str | None = Field(max_length=36)


def week_key(day: date) -> tuple[int, int]:
    return (day.month - 1) // 3 + 1, (day.day - 1) // 7 + 1


def scope_key(day: date) -> str:
    quarter, week = week_key(day)
    return f"Q{quarter}W{week}"


def resolve(day: date, overrides: dict[tuple[str, str], str]) -> HeroDay:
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
        periods.append(
            HeroPeriod(
                slot=slot,
                starts_at=start,
                image=daily or fallback,
                source="date" if daily else "week" if weekly else "default",
                weekly_image=fallback,
                weekly_override=bool(weekly),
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
            [
                day.replace(day=n)
                for n in range(1, calendar.monthrange(day.year, day.month)[1] + 1)
            ]
            if month
            else [day]
        )
        rules = await self.repo.overrides(
            {s for d in days for s in (d.isoformat(), scope_key(d))}
        )
        return [resolve(d, rules) for d in days]

    async def library(self) -> list[HeroImage]:
        uploads = [
            HeroImage(key=str(i), category=c, title=t)
            for i, c, t in await self.repo.library()
        ]
        return uploads + [
            HeroImage(
                key=k,
                category=name,
                title=label,
            )
            for k, (name, label) in BUNDLED.items()
        ]

    async def content(self, key: str, *, public: bool) -> bytes:
        if key in BUNDLED:
            return await run_in_threadpool((ART / f"{key}.webp").read_bytes)
        data = await self.repo.content(upload_id(key), public=public)
        if data is None:
            raise NotFoundError("이미지를 찾을 수 없습니다")
        return data

    async def upload(
        self, title: str, category: str, blob: bytes, audit: AdminService, actor: UUID
    ) -> HeroImage:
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
        await audit.log_audit(
            actor, "hero.upload", "hoondok_hero_uploads", key, item.model_dump()
        )
        return item

    async def assign(
        self, data: HeroAssignment, audit: AdminService, actor: UUID
    ) -> None:
        if (
            data.image is not None
            and data.image not in BUNDLED
            and not await self.repo.exists(upload_id(data.image))
        ):
            raise NotFoundError("이미지를 찾을 수 없습니다")
        key = data.day.isoformat() if data.scope == "date" else scope_key(data.day)
        await self.repo.assign(key, data.slot, data.image)
        await audit.log_audit(
            actor,
            "hero.assign",
            "hoondok_hero_overrides",
            uuid5(NAMESPACE_URL, f"hoondok/hero/{key}/{data.slot}"),
            data.model_dump(mode="json"),
        )
