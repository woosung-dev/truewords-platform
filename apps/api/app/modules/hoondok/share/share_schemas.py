"""훈독 나눔 계약 (API-HD-087~090). 다른 사람에게는 표시 이름(본인이 켠 경우)이나 "익명의 식구"만 보인다."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, field_validator, model_validator

MARK_MAX_ITEMS = 5
MARK_MAX_CHARS = 200
TEXT_MAX = 500
ANONYMOUS = "익명의 식구"
ShareStatus = Literal["visible", "hidden"]


def _clean(value: str) -> str:
    # 줄바꿈은 남기고 그 밖의 제어 문자는 지운다
    return "".join(ch for ch in value if ch in "\n" or ch.isprintable()).strip()


class MeditationShareInput(BaseModel):
    """API-HD-088 나누기. 화면에서 본인이 켠 항목만 담아 보낸다. 셋 다 비면 422."""

    content_id: uuid.UUID
    marked: list[str] = Field(default_factory=list, max_length=MARK_MAX_ITEMS)
    find_text: str = Field(default="", max_length=TEXT_MAX)
    act_text: str = Field(default="", max_length=TEXT_MAX)
    show_name: bool = False

    @field_validator("marked")
    @classmethod
    def clean_marks(cls, value: list[str]) -> list[str]:
        out = []
        for item in value:
            text = _clean(item)
            if len(text) > MARK_MAX_CHARS:
                raise ValueError(f"밑줄 글귀는 {MARK_MAX_CHARS}자 이하여야 합니다")
            if text:
                out.append(text)
        return out

    @field_validator("find_text", "act_text")
    @classmethod
    def clean_text(cls, value: str) -> str:
        return _clean(value)

    @model_validator(mode="after")
    def not_empty(self) -> "MeditationShareInput":
        if not (self.marked or self.find_text or self.act_text):
            raise ValueError("나눌 내용을 하나 이상 골라 주세요")
        return self


class MeditationShareItem(BaseModel):
    id: uuid.UUID
    author: str
    is_mine: bool
    created_at: datetime
    marked: list[str]
    find_text: str
    act_text: str


class MeditationShareFeed(BaseModel):
    """API-HD-087 오늘 나눔. 오늘 네 단계 훈독을 마친(서버 기록) 로그인 사용자에게만 글을 준다.

    잠겨 있으면 `items=[]` 이고 몇 명이 나눴는지(`count`)만 준다.
    """

    date: date
    content_id: uuid.UUID | None
    is_unlocked: bool
    count: int
    items: list[MeditationShareItem]
    # 다음 쪽을 부를 때 before 로 넘긴다. 더 없으면 null
    next_before: datetime | None = None


class MyMeditationShare(BaseModel):
    """API-HD-088 GET 오늘 내 나눔. 없으면 share=null."""

    share: MeditationShareItem | None
    show_name: bool = False
    is_hidden: bool = False  # 관리자가 숨김 — 다른 사람에게는 보이지 않는다


class MeditationShareAdminItem(BaseModel):
    id: uuid.UUID
    open_date: date
    display_name: str  # 숨김 판단용. 익명으로 나눴어도 관리자에게는 보인다
    show_name: bool
    status: ShareStatus
    created_at: datetime
    marked: list[str]
    find_text: str
    act_text: str


class MeditationShareAdminList(BaseModel):
    items: list[MeditationShareAdminItem]
    total: int


class MeditationShareAdminUpdate(BaseModel):
    status: ShareStatus
