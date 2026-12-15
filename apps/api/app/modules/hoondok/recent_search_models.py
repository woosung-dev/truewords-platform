"""최근 검색 — ENT-HD-036 hoondok_recent_searches (API-HD-122~125).

로그인 사용자가 말씀 검색에 넣은 말의 최근 10개다. 화면의 "최근 검색" 에만 쓰고 통계·추천에 쓰지 않는다.
검색어는 본인에게만 돌려주고 관리자 API·로그·오류 수집에 싣지 않는다. 계정 삭제 시 하드 삭제한다.

설정 행(ENT-HD-035)에 넣지 않고 별도 표로 둔 이유: 한 개 지우기를 행 id 로 받아 검색어가 주소(접근 로그)에 실리지 않게 하고,
같은 말 중복을 unique 제약으로 막는다.
"""

import uuid
from datetime import datetime

from sqlalchemy import Column, ForeignKey, UniqueConstraint, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class RecentSearchRow(SQLModel, table=True):
    """ENT-HD-036 검색어마다 사용자당 1건."""

    __tablename__ = "hoondok_recent_searches"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (UniqueConstraint("user_id", "query", name="uq_hoondok_recent_searches_user_query"),)

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    user_id: uuid.UUID = Field(sa_column=Column(Uuid, ForeignKey("users.id"), nullable=False, index=True))
    query: str = Field(max_length=200)
    searched_at: datetime = Field(default_factory=utcnow)
