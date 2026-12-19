from uuid import UUID, uuid4

from sqlalchemy import Index
from sqlmodel import Field, SQLModel


class HeroUpload(SQLModel, table=True):
    __tablename__ = "hoondok_hero_uploads"  # pyright: ignore[reportAssignmentType]
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    category: str = Field(max_length=32)
    title: str = Field(max_length=80)
    content: bytes


class HeroOverride(SQLModel, table=True):
    __tablename__ = "hoondok_hero_overrides"  # pyright: ignore[reportAssignmentType]
    __table_args__ = (Index("ix_hero_image", "image"),)
    # 분기/주차 또는 서비스 날짜와 시간대로 한 자리를 정한다.
    scope: str = Field(max_length=10, primary_key=True)
    slot: str = Field(max_length=5, primary_key=True)
    image: str = Field(max_length=36)


class HeroPrompt(SQLModel, table=True):
    __tablename__ = "hoondok_hero_prompts"  # pyright: ignore[reportAssignmentType]
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    title: str = Field(max_length=80)
    method: str = Field(default="guided", max_length=12)
    style: str
    scene: str
    composition: str
    dawn: str
    day: str
    dusk: str
    night: str


class HeroSet(SQLModel, table=True):
    __tablename__ = "hoondok_hero_sets"  # pyright: ignore[reportAssignmentType]
    id: UUID = Field(default_factory=uuid4, primary_key=True)
    title: str = Field(max_length=80)
    category: str = Field(max_length=32)
    prompt_id: UUID | None = Field(
        default=None, foreign_key="hoondok_hero_prompts.id", ondelete="SET NULL"
    )
    dawn: str = Field(max_length=36)
    day: str = Field(max_length=36)
    dusk: str = Field(max_length=36)
    night: str = Field(max_length=36)
