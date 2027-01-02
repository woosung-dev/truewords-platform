"""관리자 원문 탐색·운영자 편집 구간. 내부 청크 주소 입력은 받지 않는다."""

import uuid
from typing import Annotated

from fastapi import APIRouter, Depends, Query, Response
from sqlalchemy.ext.asyncio import AsyncSession

from app.core.common.database import get_async_session
from app.core.config import settings
from app.modules.admin.dependencies import AdminPrincipal, get_admin_service, get_current_admin, verify_csrf
from app.modules.admin.service import AdminService
from app.modules.hoondok.content_admin.source_repository import SourceRepository
from app.modules.hoondok.content_admin.source_schemas import (
    SourceBook,
    SourcePassages,
    SourceRangeInput,
    SourceRangeMerge,
    SourceRangeResult,
    SourceRangeSplit,
    SourceRangeUpdate,
    SourceSnapshotInfo,
)
from app.modules.hoondok.content_admin.source_service import SourceService
from app.modules.qdrant import get_raw_client

router = APIRouter(
    prefix="/admin/hoondok",
    tags=["admin-hoondok-sources"],
    dependencies=[Depends(get_current_admin), Depends(verify_csrf)],
)


def service(session: Annotated[AsyncSession, Depends(get_async_session)]):
    return SourceService(SourceRepository(session), get_raw_client(), settings.collection_name)


def private(response: Response):
    response.headers["Cache-Control"] = "private, no-store"


@router.get("/source-books", response_model=list[SourceBook])
async def source_books(response: Response, svc: Annotated[SourceService, Depends(service)]):
    private(response)
    return await svc.books()


@router.post("/source-books/{right_id}/snapshots", response_model=SourceSnapshotInfo)
async def create_snapshot(right_id: uuid.UUID, response: Response, svc: Annotated[SourceService, Depends(service)]):
    private(response)
    return await svc.make_snapshot(right_id)


@router.get("/source-snapshots/{snapshot_id}/passages", response_model=SourcePassages)
async def source_passages(
    snapshot_id: uuid.UUID,
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    offset: Annotated[int, Query(ge=0)] = 0,
    limit: Annotated[int, Query(ge=1, le=200)] = 40,
    start_block_id: Annotated[str | None, Query(max_length=36)] = None,
):
    private(response)
    return await svc.passages(snapshot_id, offset, limit, start_block_id)


@router.get("/source-ranges", response_model=list[SourceRangeResult])
async def source_ranges(
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    content_right_id: uuid.UUID | None = None,
):
    private(response)
    return await svc.list_ranges(content_right_id)


@router.get("/source-ranges/{range_id}", response_model=SourceRangeResult)
async def source_range(range_id: uuid.UUID, response: Response, svc: Annotated[SourceService, Depends(service)]):
    private(response)
    return await svc.result(await svc.get_range(range_id))


@router.post("/source-ranges", response_model=SourceRangeResult, status_code=201)
async def create_range(
    data: SourceRangeInput,
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    private(response)
    return await svc.create_range(data, audit, admin["user_id"])


@router.put("/source-ranges/{range_id}", response_model=SourceRangeResult)
async def update_range(
    range_id: uuid.UUID,
    data: SourceRangeUpdate,
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    private(response)
    return await svc.update_range(range_id, data, audit, admin["user_id"])


@router.post("/source-ranges/{range_id}/split", response_model=list[SourceRangeResult])
async def split_range(
    range_id: uuid.UUID,
    data: SourceRangeSplit,
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    private(response)
    return await svc.split(range_id, data, audit, admin["user_id"])


@router.post("/source-ranges/{range_id}/merge", response_model=SourceRangeResult)
async def merge_ranges(
    range_id: uuid.UUID,
    data: SourceRangeMerge,
    response: Response,
    svc: Annotated[SourceService, Depends(service)],
    audit: Annotated[AdminService, Depends(get_admin_service)],
    admin: Annotated[AdminPrincipal, Depends(get_current_admin)],
):
    private(response)
    return await svc.merge(range_id, data, audit, admin["user_id"])
