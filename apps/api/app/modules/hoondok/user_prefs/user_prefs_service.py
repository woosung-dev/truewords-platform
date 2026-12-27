"""화면 설정 (API-HD-120·121) — 메뉴 즐겨찾기·사진 카드 모양·형광펜 마지막 색.

- 로그인 사용자의 값은 서버가 원본이다. 본인 것만 읽고 쓴다. 비로그인 값은 웹이 기기에 두고 로그인 때 source=device 로 한 번 올린다.
- 저장값은 읽을 때 다시 검증한다 — 모양이 틀린 칸은 버리고 나머지는 살린다. 값은 로그에 남기지 않는다.
"""

import uuid
from typing import Any

from fastapi import HTTPException
from pydantic import ValidationError
from sqlalchemy.exc import IntegrityError
from starlette.concurrency import run_in_threadpool

from app.core.common.clock import utcnow
from app.modules.hoondok.user_prefs.card_photos import (
    CardPhoto,
    CardPhotoInput,
    clean_photo,
)
from app.modules.hoondok.user_prefs.user_prefs_repository import UserPrefsRepository
from app.modules.hoondok.user_prefs.user_prefs_schemas import (
    CARD_LOOKS_MAX,
    MENU_MAX,
    WORKS_MAX,
    CardLook,
    Favorites,
    FavoriteWork,
    HighlightColor,
    UserPrefs,
    UserPrefsPatch,
)
from app.modules.hoondok.user_prefs_models import CardPhotoRow, UserPrefsRow


def _favorites(raw: object) -> Favorites:
    try:
        return Favorites.model_validate(raw)
    except ValidationError:
        return Favorites()


def _looks(raw: object) -> dict[uuid.UUID, CardLook]:
    out: dict[uuid.UUID, CardLook] = {}
    if not isinstance(raw, dict):
        return out
    for key, value in raw.items():
        try:
            out[uuid.UUID(str(key))] = CardLook.model_validate(value)
        except ValueError, ValidationError:
            continue
    return out


def _color(raw: object) -> HighlightColor | None:
    if raw == 1:
        return 1
    if raw == 2:
        return 2
    if raw == 3:
        return 3
    return None


def _prefs(row: UserPrefsRow | None) -> UserPrefs:
    data: dict[str, Any] = row.prefs if row and isinstance(row.prefs, dict) else {}
    return UserPrefs(
        favorites=_favorites(data.get("favorites")),
        card_looks=_looks(data.get("card_looks")),
        highlight_color=_color(data.get("highlight_color")),
        updated_at=row.updated_at if row else None,
    )


def _union(current: Favorites, more: Favorites) -> Favorites:
    """서버 값이 앞, 서버에 없는 기기 값만 뒤에 더한다."""
    menu = list(dict.fromkeys([*current.menu, *more.menu]))[:MENU_MAX]
    seen = {w.series for w in current.works}
    works: list[FavoriteWork] = [*current.works]
    for work in more.works:
        if work.series not in seen:
            seen.add(work.series)
            works.append(work)
    return Favorites(menu=menu, works=works[:WORKS_MAX])


class UserPrefsService:
    def __init__(self, repo: UserPrefsRepository) -> None:
        self.repo = repo

    async def mine(self, user_id: uuid.UUID) -> UserPrefs:
        return _prefs(await self.repo.get(user_id))

    async def patch(self, user_id: uuid.UUID, data: UserPrefsPatch) -> UserPrefs:
        try:
            return await self._patch(user_id, data)
        except IntegrityError:
            # 두 탭이 첫 행을 동시에 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._patch(user_id, data)

    async def _patch(self, user_id: uuid.UUID, data: UserPrefsPatch) -> UserPrefs:
        row = await self.repo.get(user_id, for_update=True)
        current = _prefs(row)
        favorites = current.favorites
        looks = dict(current.card_looks)
        color = current.highlight_color
        is_device = data.source == "device"
        if data.favorites is not None:
            favorites = _union(favorites, data.favorites) if is_device else data.favorites
        if data.card_looks is not None:
            for card_id, look in data.card_looks.items():
                if is_device and card_id in looks:
                    continue  # 서버 값 우선
                looks.pop(card_id, None)  # 다시 고른 카드는 맨 뒤(최근)로
                looks[card_id] = look
        if data.highlight_color is not None and not (is_device and color is not None):
            color = data.highlight_color
        kept = list(looks.items())[-CARD_LOOKS_MAX:]
        now = utcnow()
        if row is None:
            row = UserPrefsRow(user_id=user_id, prefs={}, created_at=now)
        # 새 dict 로 바꿔 넣는다 — JSON 칸은 제자리 변경을 감지하지 못한다
        row.prefs = {
            "favorites": favorites.model_dump(mode="json"),
            "card_looks": {str(k): v.model_dump(mode="json") for k, v in kept},
            "highlight_color": color,
        }
        row.updated_at = now
        self.repo.add(row)
        await self.repo.commit()
        return _prefs(row)

    async def photos(self, user_id: uuid.UUID) -> list[CardPhoto]:
        return [CardPhoto.from_row(row) for row in await self.repo.photos(user_id)]

    async def add_photo(self, user_id: uuid.UUID, data: CardPhotoInput) -> CardPhoto:
        if data.owner != user_id:
            raise HTTPException(403, "로그인 계정을 확인해 주세요.")
        rows = await self.repo.photos(user_id)
        free = {1, 2} - {row.slot for row in rows}
        if not free:
            raise HTTPException(409, "사진은 두 장까지 저장할 수 있습니다.")
        jpeg = await run_in_threadpool(clean_photo, data.jpeg)
        if any(row.jpeg == jpeg for row in rows):
            raise HTTPException(409, "이미 추가한 사진입니다.")
        row = CardPhotoRow(user_id=user_id, slot=min(free), jpeg=jpeg)
        result = CardPhoto.from_row(row)
        if not await self.repo.add_photo(row):
            await self.repo.rollback()
            raise HTTPException(401, "로그인이 필요합니다")
        try:
            await self.repo.commit()
        except IntegrityError:
            await self.repo.rollback()
            raise HTTPException(409, "사진 목록이 바뀌었습니다.") from None
        return result

    async def delete_photo(self, user_id: uuid.UUID, photo_id: uuid.UUID) -> None:
        await self.repo.delete_photo(user_id, photo_id)
        await self.repo.commit()
