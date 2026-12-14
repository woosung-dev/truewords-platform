"""읽음 표시 — ENT-HD-030 hoondok_read_ranges (API-HD-096).

로그인 사용자가 원문 구간을 끝까지 읽은 청크 범위다. 권(volume)마다 사용자당 1건이고 범위는 합쳐서 둔다.
목차 칸의 읽음·읽는 중 표시에만 쓴다. 본인에게만 돌려주고 관리자 API·로그에 싣지 않는다.
"""

import uuid
from datetime import datetime

from sqlalchemy import JSON, Column, ForeignKey, UniqueConstraint, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class ReadRangeRow(SQLModel, table=True):
    """ENT-HD-030 권마다 사용자당 1건. 계정 삭제 시 하드 삭제한다."""

    __tablename__ = "hoondok_read_ranges"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (UniqueConstraint("user_id", "volume", name="uq_hoondok_read_ranges_user_volume"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    volume: str = Field(max_length=512)  # 원시 volume (content_rights.volume 과 같은 식별자, FK 아님)
    ranges: list[list[int]] = Field(sa_column=Column(JSON, nullable=False))  # [[처음, 끝], …] 합친 뒤 정렬
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)
