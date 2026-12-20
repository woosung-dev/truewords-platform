"""서고 분류 관리 (API-HD-148~151).

분류는 관리자가 만든 목록이고 시작은 비어 있다(시드 없음). 시리즈 키는 코드 상수(`BOOK_SERIES_TITLES`)만 받는다.
쓰기는 flush 뒤 log_audit 가 한 번에 커밋한다(감사 기록 없는 변경을 남기지 않는다).
"""

import uuid

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.library_categories.library_categories_repository import (
    LibraryCategoryRepository,
)
from app.modules.hoondok.library_categories.library_categories_schemas import (
    LibraryCategoryAdminItem,
    LibraryCategoryAdminListResponse,
    LibraryCategoryCreate,
    LibraryCategoryUpdate,
    LibrarySeriesOption,
)
from app.modules.hoondok.library_category_models import LibraryCategory
from app.modules.hoondok.reading.library_series import BOOK_SERIES_TITLES

NOT_FOUND = "분류를 찾을 수 없어요"
DUPLICATE = "같은 이름의 분류가 있어요"
SAVE_RACE = "다른 변경과 겹쳤어요. 다시 시도해 주세요"
TARGET_TABLE = "hoondok_library_categories"


def _check_series(keys: list[str]) -> None:
    """코드에 등록된 시리즈 키만, 한 번씩만 받는다. 어기면 422."""
    unknown = [k for k in keys if k not in BOOK_SERIES_TITLES]
    if unknown:
        raise InvalidError(f"알 수 없는 시리즈예요: {', '.join(unknown)}")
    if len(set(keys)) != len(keys):
        raise InvalidError("같은 시리즈를 두 번 넣을 수 없어요")


def _is_name_conflict(error: IntegrityError) -> bool:
    """이름 unique 위반인지. PostgreSQL 은 제약 이름, SQLite 는 "표.칼럼" 을 메시지에 싣는다."""
    message = str(error.orig)
    return (
        "uq_hoondok_library_categories_name" in message
        or "hoondok_library_categories.name" in message
    )


class LibraryCategoryAdminService:
    def __init__(self, repo: LibraryCategoryRepository) -> None:
        self.repo = repo

    def _item(
        self, cat: LibraryCategory, series_keys: list[str]
    ) -> LibraryCategoryAdminItem:
        return LibraryCategoryAdminItem(
            id=cat.id,
            name=cat.name,
            sort_order=cat.sort_order,
            is_visible=cat.is_visible,
            series_keys=series_keys,
            created_at=cat.created_at,
            updated_at=cat.updated_at,
        )

    async def list(self) -> LibraryCategoryAdminListResponse:
        """API-HD-148 분류 전부(숨김 포함, 순서 → 이름순)와 넣을 수 있는 시리즈."""
        by_category: dict[uuid.UUID, list[str]] = {}
        for row in await self.repo.list_series():
            by_category.setdefault(row.category_id, []).append(row.series_key)
        return LibraryCategoryAdminListResponse(
            items=[
                self._item(c, by_category.get(c.id, []))
                for c in await self.repo.list_categories()
            ],
            series_options=[
                LibrarySeriesOption(series_key=k, title=t)
                for k, t in BOOK_SERIES_TITLES.items()
            ],
        )

    async def _check_name(self, name: str, own_id: uuid.UUID | None) -> None:
        other = await self.repo.get_by_name(name)
        if other is not None and other.id != own_id:
            raise ConflictError(DUPLICATE)

    async def _save(self, cat: LibraryCategory, series_keys: list[str] | None) -> None:
        try:
            await self.repo.save(cat, series_keys)
        except IntegrityError as error:
            # 동시에 같은 이름을 만들었거나, 같은 시리즈를 서로 다른 분류에 넣었다(series_key PK)
            raise ConflictError(
                DUPLICATE if _is_name_conflict(error) else SAVE_RACE
            ) from None

    async def create(
        self, data: LibraryCategoryCreate, audit: AdminService, actor_id: uuid.UUID
    ) -> LibraryCategoryAdminItem:
        """API-HD-149 → 201. 맨 뒤 순서로 들어간다. 409 같은 이름, 422 알 수 없는 시리즈."""
        _check_series(data.series_keys)
        await self._check_name(data.name, None)
        cat = LibraryCategory(
            name=data.name,
            is_visible=data.is_visible,
            sort_order=await self.repo.max_sort_order() + 1,
        )
        await self._save(cat, data.series_keys)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="library_category.create",
            target_table=TARGET_TABLE,
            target_id=cat.id,
            changes=data.model_dump(mode="json"),
        )
        return self._item(cat, await self.repo.series_of(cat.id))

    async def update(
        self,
        category_id: uuid.UUID,
        data: LibraryCategoryUpdate,
        audit: AdminService,
        actor_id: uuid.UUID,
    ) -> LibraryCategoryAdminItem:
        """API-HD-150 보낸 필드만. 404 없음, 409 같은 이름, 422 알 수 없는 시리즈·필수 값 비움."""
        cat = await self.repo.get(category_id)
        if cat is None:
            raise NotFoundError(NOT_FOUND)
        changes = data.model_dump(exclude_unset=True)
        for field in ("name", "is_visible", "sort_order", "series_keys"):
            if field in changes and changes[field] is None:
                raise InvalidError("비울 수 없는 값이에요")
        if "series_keys" in changes:
            _check_series(changes["series_keys"])
        if "name" in changes:
            await self._check_name(changes["name"], cat.id)
            cat.name = changes["name"]
        if "is_visible" in changes:
            cat.is_visible = changes["is_visible"]
        if "sort_order" in changes:
            cat.sort_order = changes["sort_order"]
        cat.updated_at = utcnow()
        await self._save(cat, changes.get("series_keys"))
        await audit.log_audit(
            admin_user_id=actor_id,
            action="library_category.update",
            target_table=TARGET_TABLE,
            target_id=cat.id,
            changes=data.model_dump(exclude_unset=True, mode="json"),
        )
        return self._item(cat, await self.repo.series_of(cat.id))

    async def delete(
        self, category_id: uuid.UUID, audit: AdminService, actor_id: uuid.UUID
    ) -> None:
        """API-HD-151 → 204. 넣어 둔 시리즈는 분류 없음("기타")으로 돌아간다."""
        cat = await self.repo.get(category_id)
        if cat is None:
            raise NotFoundError(NOT_FOUND)
        name = cat.name
        series_keys = await self.repo.series_of(cat.id)
        await self.repo.delete(cat)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="library_category.delete",
            target_table=TARGET_TABLE,
            target_id=category_id,
            changes={"name": name, "series_keys": series_keys},
        )
