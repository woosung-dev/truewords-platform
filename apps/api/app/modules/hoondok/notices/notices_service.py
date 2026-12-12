"""훈독 공지 (API-HD-078~082).

공개 범위는 status=published 글뿐이다. 분류는 관리자가 만든 목록이고, 사용자 화면에는 게시 글이 있는 분류만 탭으로 보인다.
쓰기는 flush 뒤 log_audit 가 한 번에 커밋한다(감사 기록 없는 변경을 남기지 않는다).
"""

import re
import uuid

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.notice_models import Notice, NoticeCategory
from app.modules.hoondok.notices.notices_repository import NoticeRepository
from app.modules.hoondok.notices.notices_schemas import (
    NoticeAdminCreate,
    NoticeAdminItem,
    NoticeAdminListResponse,
    NoticeAdminUpdate,
    NoticeCategoryAdminItem,
    NoticeCategoryAdminListResponse,
    NoticeCategoryCreate,
    NoticeCategoryPublic,
    NoticeCategoryUpdate,
    NoticeDetail,
    NoticeListResponse,
    NoticeNeighbor,
    NoticeSummary,
)

PUBLISHED = "published"
EXCERPT_LIMIT = 80
NOT_FOUND = "공지를 찾을 수 없어요"
CATEGORY_NOT_FOUND = "분류를 찾을 수 없어요"
CATEGORY_DUPLICATE = "같은 이름의 분류가 있어요"
_SPACES = re.compile(r"\s+")


def make_excerpt(body: str, limit: int = EXCERPT_LIMIT) -> str:
    """본문 앞부분 — 줄바꿈·공백을 한 칸으로 줄이고 limit 자를 넘으면 자른 뒤 '…' 를 붙인다."""
    flat = _SPACES.sub(" ", body).strip()
    return flat if len(flat) <= limit else flat[:limit].rstrip() + "…"


def _category(cat: NoticeCategory | None) -> NoticeCategoryPublic | None:
    return NoticeCategoryPublic(id=cat.id, name=cat.name) if cat is not None else None


class NoticeService:
    """API-HD-078·079 공개 읽기. 인증 없음."""

    def __init__(self, repo: NoticeRepository) -> None:
        self.repo = repo

    async def list(self, category_id: uuid.UUID | None, page: int, page_size: int) -> NoticeListResponse:
        rows, total = await self.repo.page_published(category_id, (page - 1) * page_size, page_size)
        cats = await self.repo.categories_by_id({r.category_id for r in rows if r.category_id is not None})
        items = [
            NoticeSummary(
                id=r.id,
                title=r.title,
                category=_category(cats.get(r.category_id) if r.category_id else None),
                pinned=r.pinned,
                published_at=r.published_at or r.created_at,
                excerpt=make_excerpt(r.body),
            )
            for r in rows
        ]
        categories = [NoticeCategoryPublic(id=c.id, name=c.name) for c in await self.repo.published_categories()]
        return NoticeListResponse(items=items, total=total, page=page, page_size=page_size, categories=categories)

    async def get(self, notice_id: uuid.UUID) -> NoticeDetail:
        notice = await self.repo.get(notice_id)
        if notice is None or notice.status != PUBLISHED:
            raise NotFoundError(NOT_FOUND)  # 초안은 존재를 알리지 않는다
        cat = await self.repo.get_category(notice.category_id) if notice.category_id else None
        older, newer = await self.repo.neighbors(notice)
        return NoticeDetail(
            id=notice.id,
            title=notice.title,
            category=_category(cat),
            pinned=notice.pinned,
            published_at=notice.published_at or notice.created_at,
            body=notice.body,
            prev=NoticeNeighbor(id=older.id, title=older.title) if older else None,
            next=NoticeNeighbor(id=newer.id, title=newer.title) if newer else None,
        )


class NoticeAdminService:
    """API-HD-080~082 분류·글 관리. 변경마다 감사 기록."""

    def __init__(self, repo: NoticeRepository) -> None:
        self.repo = repo

    # --- 분류 (API-HD-080) ----------------------------------------------------

    async def list_categories(self) -> NoticeCategoryAdminListResponse:
        counts = await self.repo.category_counts()
        return NoticeCategoryAdminListResponse(
            items=[
                NoticeCategoryAdminItem(
                    id=c.id,
                    name=c.name,
                    position=c.position,
                    notice_count=counts.get(c.id, (0, 0))[0],
                    published_count=counts.get(c.id, (0, 0))[1],
                )
                for c in await self.repo.list_categories()
            ]
        )

    async def _category_item(self, cat: NoticeCategory) -> NoticeCategoryAdminItem:
        total, published = (await self.repo.category_counts()).get(cat.id, (0, 0))
        return NoticeCategoryAdminItem(
            id=cat.id, name=cat.name, position=cat.position, notice_count=total, published_count=published
        )

    async def _check_name(self, name: str, own_id: uuid.UUID | None) -> None:
        other = await self.repo.get_category_by_name(name)
        if other is not None and other.id != own_id:
            raise ConflictError(CATEGORY_DUPLICATE)

    async def _save_category(self, cat: NoticeCategory) -> None:
        try:
            await self.repo.save(cat)
        except IntegrityError:
            raise ConflictError(CATEGORY_DUPLICATE) from None  # 동시에 같은 이름을 만들었다

    async def create_category(
        self, data: NoticeCategoryCreate, audit: AdminService, actor_id: uuid.UUID
    ) -> NoticeCategoryAdminItem:
        await self._check_name(data.name, None)
        cat = NoticeCategory(name=data.name, position=await self.repo.max_category_position() + 1)
        await self._save_category(cat)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice_category.create",
            target_table="hoondok_notice_categories",
            target_id=cat.id,
            changes=data.model_dump(mode="json"),
        )
        return await self._category_item(cat)

    async def update_category(
        self, category_id: uuid.UUID, data: NoticeCategoryUpdate, audit: AdminService, actor_id: uuid.UUID
    ) -> NoticeCategoryAdminItem:
        cat = await self.repo.get_category(category_id)
        if cat is None:
            raise NotFoundError(CATEGORY_NOT_FOUND)
        changes = data.model_dump(exclude_unset=True)
        if "name" in changes:
            if changes["name"] is None:
                raise InvalidError("분류 이름은 비울 수 없어요")
            await self._check_name(changes["name"], cat.id)
            cat.name = changes["name"]
        if "position" in changes:
            if changes["position"] is None:
                raise InvalidError("순서는 비울 수 없어요")
            cat.position = changes["position"]
        await self._save_category(cat)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice_category.update",
            target_table="hoondok_notice_categories",
            target_id=cat.id,
            changes=data.model_dump(exclude_unset=True, mode="json"),
        )
        return await self._category_item(cat)

    async def delete_category(self, category_id: uuid.UUID, audit: AdminService, actor_id: uuid.UUID) -> None:
        cat = await self.repo.get_category(category_id)
        if cat is None:
            raise NotFoundError(CATEGORY_NOT_FOUND)
        name = cat.name
        await self.repo.delete_category(cat)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice_category.delete",
            target_table="hoondok_notice_categories",
            target_id=category_id,
            changes={"name": name},
        )

    # --- 글 (API-HD-081·082) --------------------------------------------------

    async def _admin_item(self, notice: Notice) -> NoticeAdminItem:
        cat = await self.repo.get_category(notice.category_id) if notice.category_id else None
        return NoticeAdminItem(
            id=notice.id,
            title=notice.title,
            body=notice.body,
            category=_category(cat),
            status=notice.status,  # pyright: ignore[reportArgumentType]
            pinned=notice.pinned,
            published_at=notice.published_at,
            created_at=notice.created_at,
            updated_at=notice.updated_at,
        )

    async def list(
        self, status: str | None, category_id: uuid.UUID | None, page: int, page_size: int
    ) -> NoticeAdminListResponse:
        rows, total = await self.repo.page_admin(status, category_id, (page - 1) * page_size, page_size)
        cats = await self.repo.categories_by_id({r.category_id for r in rows if r.category_id is not None})
        items = [
            NoticeAdminItem(
                id=r.id,
                title=r.title,
                body=r.body,
                category=_category(cats.get(r.category_id) if r.category_id else None),
                status=r.status,  # pyright: ignore[reportArgumentType]
                pinned=r.pinned,
                published_at=r.published_at,
                created_at=r.created_at,
                updated_at=r.updated_at,
            )
            for r in rows
        ]
        return NoticeAdminListResponse(items=items, total=total, page=page, page_size=page_size)

    async def get(self, notice_id: uuid.UUID) -> NoticeAdminItem:
        notice = await self.repo.get(notice_id)
        if notice is None:
            raise NotFoundError(NOT_FOUND)
        return await self._admin_item(notice)

    async def _check_category(self, category_id: uuid.UUID | None) -> None:
        if category_id is not None and await self.repo.get_category(category_id) is None:
            raise InvalidError(CATEGORY_NOT_FOUND)

    async def create(self, data: NoticeAdminCreate, audit: AdminService, actor_id: uuid.UUID) -> NoticeAdminItem:
        await self._check_category(data.category_id)
        now = utcnow()
        notice = Notice(
            **data.model_dump(),
            published_at=now if data.status == PUBLISHED else None,
            created_at=now,
            updated_at=now,
        )
        await self.repo.save(notice)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice.create",
            target_table="hoondok_notices",
            target_id=notice.id,
            changes=data.model_dump(mode="json", exclude={"body"}),
        )
        return await self._admin_item(notice)

    async def update(
        self, notice_id: uuid.UUID, data: NoticeAdminUpdate, audit: AdminService, actor_id: uuid.UUID
    ) -> NoticeAdminItem:
        notice = await self.repo.get(notice_id)
        if notice is None:
            raise NotFoundError(NOT_FOUND)
        changes = data.model_dump(exclude_unset=True)
        for key in ("title", "body", "status", "pinned"):
            if key in changes and changes[key] is None:
                raise InvalidError(f"{key} 는 비울 수 없어요")
        if "category_id" in changes:
            await self._check_category(changes["category_id"])
        for key, value in changes.items():
            setattr(notice, key, value)
        now = utcnow()
        if notice.status == PUBLISHED and notice.published_at is None:
            notice.published_at = now  # 처음 게시한 시각만 남긴다
        notice.updated_at = now
        await self.repo.save(notice)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice.update",
            target_table="hoondok_notices",
            target_id=notice.id,
            changes=data.model_dump(exclude_unset=True, mode="json", exclude={"body"})
            | ({"body": "changed"} if "body" in changes else {}),
        )
        return await self._admin_item(notice)

    async def delete(self, notice_id: uuid.UUID, audit: AdminService, actor_id: uuid.UUID) -> None:
        notice = await self.repo.get(notice_id)
        if notice is None:
            raise NotFoundError(NOT_FOUND)
        title = notice.title
        await self.repo.delete_notice(notice)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="notice.delete",
            target_table="hoondok_notices",
            target_id=notice_id,
            changes={"title": title},
        )
