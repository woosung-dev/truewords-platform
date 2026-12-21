"""화면 설정 — ENT-HD-035 hoondok_user_prefs (API-HD-120·121).

메뉴 즐겨찾기·사진 카드 모양·형광펜 마지막 색을 사용자당 한 행(JSON)으로 둔다. 개인 글·검색어는 담지 않는다.
본인에게만 돌려주고 관리자 API·로그에 싣지 않는다. 계정 삭제 시 하드 삭제한다.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, CheckConstraint, UniqueConstraint, Column, ForeignKey, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class UserPrefsRow(SQLModel, table=True):
    """ENT-HD-035 사용자당 1건."""

    __tablename__ = "hoondok_user_prefs"  # pyright: ignore[reportAssignmentType]

    user_id: uuid.UUID = Field(
        sa_column=Column(Uuid, ForeignKey("users.id"), primary_key=True)
    )
    # {"favorites": {...}, "card_looks": {카드 id: 모양}, "highlight_color": 1~3} — 읽을 때 다시 검증한다
    prefs: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class CardPhotoRow(SQLModel, table=True):
    __tablename__ = "hoondok_card_photos"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (
        UniqueConstraint("user_id", "slot"),
        CheckConstraint("slot IN (1, 2)", name="card_photo_slot"),
    )
    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(foreign_key="users.id", ondelete="CASCADE")
    slot: int
    jpeg: bytes = Field(repr=False)
