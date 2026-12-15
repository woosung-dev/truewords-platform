"""화면 설정 계약 (API-HD-120·121) — 메뉴 즐겨찾기·사진 카드 모양·형광펜 마지막 색.

`Favorites` 는 웹 `features/hoondok/menu/favorites.ts`, `CardLook` 은 `features/hoondok/cards/look.ts`,
형광펜 색은 `library/highlight-range.ts` 와 같은 모양이다. 모르는 키·목록 밖 값·넘치는 개수는 422 로 거절한다(잘라 저장하지 않는다).
즐겨찾기 중복은 지운다(순서 유지).
"""

import uuid
from datetime import datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

MENU_MAX = 40  # 메뉴 즐겨찾기 상한(메뉴 항목 수보다 넉넉하게)
WORKS_MAX = 60  # 말씀(저작물) 즐겨찾기 상한
CARD_LOOKS_MAX = 200  # 카드 모양을 기억하는 카드 수 — 넘으면 오래전에 고른 카드부터 버린다

MenuId = Annotated[str, Field(pattern=r"^[a-z0-9][a-z0-9-]{0,39}$")]
HighlightColor = Literal[1, 2, 3]
PrefsSource = Literal["user", "device"]


class _Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class FavoriteWork(_Strict):
    """칩 이름을 서고 응답 없이 그리려고 제목을 함께 둔다."""

    series: str = Field(min_length=1, max_length=512)
    title: str = Field(min_length=1, max_length=200)


class Favorites(_Strict):
    menu: list[MenuId] = Field(default_factory=list, max_length=MENU_MAX)
    works: list[FavoriteWork] = Field(default_factory=list, max_length=WORKS_MAX)

    @field_validator("menu")
    @classmethod
    def unique_menu(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))

    @field_validator("works")
    @classmethod
    def unique_works(cls, value: list[FavoriteWork]) -> list[FavoriteWork]:
        seen: set[str] = set()
        out: list[FavoriteWork] = []
        for work in value:
            if work.series not in seen:
                seen.add(work.series)
                out.append(work)
        return out


class CardLook(_Strict):
    """사진 카드 모양 — 비율·바탕·출처 표시(웹 look.ts 허용 목록)."""

    format: Literal["feed", "story"]
    bg: Literal["field", "sunlit", "lake", "orchard", "book"]
    src: Literal["full", "book"]


class UserPrefs(BaseModel):
    """API-HD-120·121 응답. 저장한 적이 없으면 빈 값·highlight_color=null·updated_at=null."""

    favorites: Favorites
    # 카드 id → 마지막에 고른 모양. 오래전에 고른 것부터 앞에 있다
    card_looks: dict[uuid.UUID, CardLook]
    highlight_color: HighlightColor | None
    updated_at: datetime | None


class UserPrefsPatch(_Strict):
    """API-HD-121 본문. 보낸 칸만 바꾼다(null 이나 빠진 칸은 그대로).

    - source=user: favorites 는 통째로 바꾸고, card_looks 는 보낸 카드만 바꾸고, highlight_color 는 바꾼다.
    - source=device(예전 기기 값 올리기): favorites 는 서버 값 뒤에 없는 것만 더하고(합집합), card_looks 는 서버에 없는 카드만 더하고,
      highlight_color 는 서버에 값이 없을 때만 넣는다.
    """

    favorites: Favorites | None = None
    card_looks: dict[uuid.UUID, CardLook] | None = Field(default=None, max_length=CARD_LOOKS_MAX)
    highlight_color: HighlightColor | None = None
    source: PrefsSource = "user"
