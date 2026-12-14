"""화면 설정 — ENT-HD-031 hoondok_user_prefs (API-HD-097).

로그인 사용자의 메뉴 즐겨찾기와 카드마다 마지막에 고른 사진 카드 모양이다. 사용자당 1건(JSON 한 칸).
본인에게만 돌려주고 관리자 API·로그에 싣지 않는다.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import JSON, Column, ForeignKey, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class UserPrefsRow(SQLModel, table=True):
    """ENT-HD-031 사용자당 1건. 계정 삭제 시 하드 삭제한다."""

    __tablename__ = "hoondok_user_prefs"  # pyright: ignore[reportAssignmentType]

    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), primary_key=True))
    prefs: dict[str, Any] = Field(sa_column=Column(JSON, nullable=False))  # {favorites, card_looks} (검증된 값만)
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
