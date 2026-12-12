"""훈독 배경음 — ENT-HD-025 hoondok_bgm_tracks (API-HD-083~086).

네 단계 훈독 동안 반복해서 트는 음악. 말씀마다 따로 두지 않고 모든 훈독이 같은 목록을 쓴다.
관리자가 그림·제목·한 줄 설명·음원을 올린다. 파일은 미디어 폴더에 두고 레코드만 DB에 둔다.
"""

import uuid
from datetime import datetime

from sqlalchemy import Column, String
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class BgmTrack(SQLModel, table=True):
    """ENT-HD-025 배경음 한 곡. `is_active` 인 곡만 사용자에게 보인다. 순서는 `position` 작은 값이 앞."""

    __tablename__ = "hoondok_bgm_tracks"  # pyright: ignore[reportAssignmentType]

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    title: str = Field(max_length=40)
    description: str = Field(default="", sa_column=Column(String(120), nullable=False, server_default=""))
    image_filename: str = Field(max_length=100)
    image_mime: str = Field(max_length=40)
    audio_filename: str = Field(max_length=100)
    audio_mime: str = Field(max_length=40)
    audio_bytes: int = 0
    is_active: bool = Field(default=True, sa_column_kwargs={"server_default": "true"})
    position: int = Field(default=0)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
