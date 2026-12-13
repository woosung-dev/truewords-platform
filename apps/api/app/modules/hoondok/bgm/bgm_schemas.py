"""훈독 배경음 계약 (API-HD-083~086). 파일 주소는 같은 origin 프록시(`/api/backend`) 기준이다."""

import uuid
from datetime import datetime

from pydantic import BaseModel, Field, field_validator


class BgmTrackPublic(BaseModel):
    """사용자에게 보이는 한 곡. 주소 끝 `v` 는 파일이 바뀌면 달라진다(브라우저 캐시 무효화)."""

    id: uuid.UUID
    title: str
    description: str
    image_url: str
    audio_url: str


class BgmTrackListResponse(BaseModel):
    items: list[BgmTrackPublic]


class BgmTrackAdmin(BgmTrackPublic):
    is_active: bool
    position: int
    audio_mime: str
    audio_bytes: int
    created_at: datetime
    updated_at: datetime


class BgmTrackAdminListResponse(BaseModel):
    items: list[BgmTrackAdmin]


class BgmTrackUpdate(BaseModel):
    """제목·설명·공개·순서 고치기. 보낸 필드만 바꾼다."""

    title: str | None = Field(default=None, min_length=1, max_length=40)
    description: str | None = Field(default=None, max_length=120)
    is_active: bool | None = None
    position: int | None = Field(default=None, ge=0, le=999)

    @field_validator("title")
    @classmethod
    def nonblank(cls, value: str | None) -> str | None:
        if value is not None and not value.strip():
            raise ValueError("제목이 필요합니다")
        return value.strip() if value is not None else None
