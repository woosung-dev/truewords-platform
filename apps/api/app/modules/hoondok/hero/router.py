from datetime import date
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, Form, Query, Response, UploadFile
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.body_limits import UPLOAD_BODY_LIMIT
from app.core.common.clock import today_kst
from app.core.common.database import get_async_session
from app.modules.admin.dependencies import (
    AdminPrincipal,
    get_admin_service,
    require_admin_role,
    verify_csrf,
)
from app.modules.admin.models import AdminRole
from app.modules.admin.service import AdminService
from app.modules.admin.upload_route import AdminUploadRoute
from app.modules.hoondok.hero.repository import HeroRepository
from app.modules.hoondok.hero.service import (
    HeroAssignment,
    HeroBatch,
    HeroDay,
    HeroFocusBatch,
    HeroImage,
    HeroService,
)
from app.modules.hoondok.hero.studio import (
    HeroPromptInput,
    HeroPromptView,
    HeroSetInput,
    HeroSetView,
    HeroStudio,
)
from app.modules.hoondok.media import MAX_IMAGE_BYTES

router = APIRouter(prefix="/hoondok/hero", tags=["hoondok"])
admin_router = APIRouter(
    prefix="/admin/hoondok/hero",
    tags=["admin-hoondok"],
    route_class=AdminUploadRoute,
    dependencies=[Depends(verify_csrf), Depends(require_admin_role(AdminRole.VIEWER))],
)


def get_hero_service(session: Annotated[AsyncSession, Depends(get_async_session)]) -> HeroService:
    return HeroService(HeroRepository(session))


Service = Annotated[HeroService, Depends(get_hero_service)]
Writer = Annotated[AdminPrincipal, Depends(require_admin_role(AdminRole.ADMIN))]


def get_studio(session: Annotated[AsyncSession, Depends(get_async_session)]) -> HeroStudio:
    return HeroStudio(HeroRepository(session))


Studio = Annotated[HeroStudio, Depends(get_studio)]
Audit = Annotated[AdminService, Depends(get_admin_service)]


@router.get("/today")
async def today_hero(service: Service, response: Response) -> HeroDay:
    response.headers["Cache-Control"] = "no-store"
    return (await service.schedule(today_kst()))[0]


@router.get("/images/{key}", response_class=Response)
async def public_hero_image(key: str, service: Service) -> Response:
    return Response(
        await service.content(key, public=True),
        media_type="image/webp",
        headers={"Cache-Control": "public, max-age=3600"},
    )


@admin_router.get("/images/{key}", response_class=Response)
async def preview_hero_image(key: str, service: Service) -> Response:
    return Response(
        await service.content(key, public=False),
        media_type="image/webp",
        headers={"Cache-Control": "private, max-age=1800"},
    )


@admin_router.get("/calendar")
async def hero_calendar(
    year: Annotated[int, Query(ge=2000, le=2099)],
    month: Annotated[int, Query(ge=1, le=12)],
    service: Service,
) -> list[HeroDay]:
    return await service.schedule(date(year, month, 1), month=True)


@admin_router.get("/images")
async def list_hero_images(service: Service) -> list[HeroImage]:
    return await service.library()


@admin_router.post("/images", status_code=201, max_body_size=UPLOAD_BODY_LIMIT)
async def upload_hero_image(
    title: Annotated[str, Form(max_length=80)],
    category: Annotated[str, Form(max_length=32)],
    file: UploadFile,
    service: Service,
    admin: Writer,
    audit: Audit,
) -> HeroImage:
    return await service.upload(title, category, await file.read(MAX_IMAGE_BYTES + 1), audit, admin["user_id"])


@admin_router.put("/calendar", status_code=204)
async def assign_hero_image(data: HeroAssignment, service: Service, admin: Writer, audit: Audit) -> None:
    await service.assign(data, audit, admin["user_id"])


@admin_router.patch("/calendar", status_code=204)
async def assign_hero_images(data: HeroBatch, service: Service, admin: Writer, audit: Audit) -> None:
    await service.assign(data, audit, admin["user_id"])


@admin_router.put("/focus", status_code=204)
async def set_hero_focus(data: HeroFocusBatch, service: Service, admin: Writer, audit: Audit) -> None:
    await service.set_focus(data, audit, admin["user_id"])


@admin_router.get("/sets")
async def list_hero_sets(studio: Studio) -> list[HeroSetView]:
    return await studio.sets()


@admin_router.post("/sets", status_code=201)
async def create_hero_set(data: HeroSetInput, studio: Studio, admin: Writer, audit: Audit) -> HeroSetView:
    return await studio.save_set(data, audit, admin["user_id"])


@admin_router.put("/sets/{key}")
async def update_hero_set(key: UUID, data: HeroSetInput, studio: Studio, admin: Writer, audit: Audit) -> HeroSetView:
    return await studio.save_set(data, audit, admin["user_id"], key)


@admin_router.delete("/sets/{key}", status_code=204)
async def delete_hero_set(key: UUID, studio: Studio, admin: Writer, audit: Audit) -> None:
    await studio.delete_set(key, audit, admin["user_id"])


@admin_router.get("/prompts")
async def list_hero_prompts(studio: Studio) -> list[HeroPromptView]:
    return await studio.prompts()


@admin_router.post("/prompts", status_code=201)
async def create_hero_prompt(data: HeroPromptInput, studio: Studio, admin: Writer, audit: Audit) -> HeroPromptView:
    return await studio.save_prompt(data, audit, admin["user_id"])


@admin_router.put("/prompts/{key}")
async def update_hero_prompt(
    key: UUID, data: HeroPromptInput, studio: Studio, admin: Writer, audit: Audit
) -> HeroPromptView:
    return await studio.save_prompt(data, audit, admin["user_id"], key)


@admin_router.delete("/prompts/{key}", status_code=204)
async def delete_hero_prompt(key: UUID, studio: Studio, admin: Writer, audit: Audit) -> None:
    await studio.delete_prompt(key, audit, admin["user_id"])
