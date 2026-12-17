"""공식 정성 (ENT-HD-038, API-HD-129~133·138) 스키마."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator

from app.modules.hoondok.practice.schemas import JEONGSEONG_MAX_DAYS, JEONGSEONG_MIN_DAYS

OfficialState = Literal["upcoming", "ongoing", "ended"]  # 저장하지 않고 날짜로 계산한다
NAME_MAX = 40
INTRO_MAX = 80
NOTICE_URL_MAX = 500


def _strip(value: object) -> object:
    return value.strip() if isinstance(value, str) else value


def _notice_url(value: object) -> object:
    # 사용자 웹의 링크(href)가 되므로 https 만 받는다. 빈 값은 링크 없음.
    if isinstance(value, str):
        value = value.strip()
        if not value:
            return None
        if not value.startswith("https://") or len(value) <= len("https://"):
            raise ValueError("공지 링크는 https:// 로 시작해야 해요")
    return value


class OfficialJeongseongCreate(BaseModel):
    """API-HD-130 본문."""

    name: str = Field(min_length=1, max_length=NAME_MAX)
    intro: str = Field(min_length=1, max_length=INTRO_MAX)
    started_on: date
    duration_days: int = Field(ge=JEONGSEONG_MIN_DAYS, le=JEONGSEONG_MAX_DAYS)
    notice_url: str | None = Field(default=None, max_length=NOTICE_URL_MAX)

    @field_validator("name", "intro", mode="before")
    @classmethod
    def _strip_text(cls, value: object) -> object:
        return _strip(value)

    @field_validator("notice_url", mode="before")
    @classmethod
    def _check_url(cls, value: object) -> object:
        return _notice_url(value)


class OfficialJeongseongUpdate(BaseModel):
    """API-HD-131 본문 — 보낸 필드만 바꾼다. 시작한 뒤에는 이름·소개만 바꿀 수 있다."""

    name: str | None = Field(default=None, min_length=1, max_length=NAME_MAX)
    intro: str | None = Field(default=None, min_length=1, max_length=INTRO_MAX)
    started_on: date | None = None
    duration_days: int | None = Field(default=None, ge=JEONGSEONG_MIN_DAYS, le=JEONGSEONG_MAX_DAYS)
    notice_url: str | None = Field(default=None, max_length=NOTICE_URL_MAX)

    @field_validator("name", "intro", mode="before")
    @classmethod
    def _strip_text(cls, value: object) -> object:
        return _strip(value)

    @field_validator("notice_url", mode="before")
    @classmethod
    def _check_url(cls, value: object) -> object:
        return _notice_url(value)


class OfficialJeongseongAdminItem(BaseModel):
    """API-HD-129~131 한 행. participants 는 함께한 사람 수(그만둔 사람 제외) — 관리자에게는 정확한 수를 보인다."""

    id: uuid.UUID
    name: str
    intro: str
    started_on: date
    duration_days: int
    end_on: date
    notice_url: str | None
    state: OfficialState
    today_day: int | None
    participants: int
    created_at: datetime
    updated_at: datetime


class OfficialJeongseongAdminListResponse(BaseModel):
    """API-HD-129 전부, 시작일 최근 순."""

    items: list[OfficialJeongseongAdminItem]


class OfficialJeongseongPublic(BaseModel):
    """API-HD-132 지금 공식 정성. participants 는 익명 숫자이고 10명 미만이면 null(DEC-PWA-040)."""

    id: uuid.UUID
    name: str
    intro: str
    started_on: date
    duration_days: int
    end_on: date
    notice_url: str | None
    state: Literal["upcoming", "ongoing"]
    today_day: int | None  # 시작 전이면 null
    participants: int | None


class OfficialJeongseongCurrentResponse(BaseModel):
    """API-HD-132. 진행 중인 것, 없으면 가장 가까운 예정 1건. 둘 다 없으면 null."""

    official: OfficialJeongseongPublic | None = None


class OfficialJeongseongJoin(BaseModel):
    """API-HD-133 본문."""

    official_id: uuid.UUID
