"""서고 분류 — ENT-HD-041 library_categories · ENT-HD-042 library_category_series (API-HD-148~151).

말씀 서고의 저작물(시리즈)을 관리자가 만든 분류로 묶는다. 시리즈 키와 제목은 코드 상수(`BOOK_SERIES_TITLES`)이고
여기에는 어느 분류에 어떤 순서로 들어가는지만 둔다. 시리즈는 분류 하나에만 속한다(`series_key` unique).
"""

import uuid
from datetime import datetime

from sqlalchemy import Column, ForeignKey, Uuid
from sqlmodel import Field, SQLModel

from app.core.common.clock import utcnow


class LibraryCategory(SQLModel, table=True):
    """ENT-HD-041 서고 분류. 숨긴 분류는 사용자 화면에 없고, 그 시리즈는 분류 없음("기타")으로 보인다."""

    __tablename__ = "hoondok_library_categories"  # pyright: ignore[reportAssignmentType]

    id: uuid.UUID = Field(default_factory=uuid.uuid4, primary_key=True)
    name: str = Field(max_length=20, unique=True)
    sort_order: int = Field(default=0)  # 작은 값이 앞. 같으면 이름순
    is_visible: bool = Field(default=True, sa_column_kwargs={"server_default": "true"})
    created_at: datetime = Field(default_factory=utcnow)
    updated_at: datetime = Field(default_factory=utcnow)


class LibraryCategorySeries(SQLModel, table=True):
    """ENT-HD-042 분류에 넣은 시리즈. 분류를 지우면 행도 지워지고 시리즈는 분류 없음으로 돌아간다."""

    __tablename__ = "hoondok_library_category_series"  # pyright: ignore[reportAssignmentType]

    series_key: str = Field(
        max_length=200, primary_key=True
    )  # content_rights.book_series 키
    category_id: uuid.UUID = Field(
        sa_column=Column(
            Uuid,
            ForeignKey("hoondok_library_categories.id", ondelete="CASCADE"),
            nullable=False,
            index=True,
        ),
    )
    sort_order: int = Field(default=0)  # 분류 안 순서. 작은 값이 앞
