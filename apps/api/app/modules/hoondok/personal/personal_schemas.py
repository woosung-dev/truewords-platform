"""맞춤 첫 말씀 답 계약 (API-HD-126~128) — 관심 주제·요즘 마음·읽는 때·읽는 분량.

선택지는 웹 `features/hoondok/personal/options.ts` 와 같은 고정 키뿐이다(자유 글 없음).
모르는 키·목록 밖 값·넘치는 개수는 422 로 거절한다(잘라 저장하지 않는다). 같은 키가 두 번 오면 한 번만 둔다(순서 유지).
"""

from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

InterestId = Literal[
    "family",
    "children",
    "tp_life",
    "prayer",
    "heart",
    "blessing",
    "daily",
    "others",
    "principle",
    "spirit",
    "peace",
    "forgive",
    "hyojeong",
    "youth",
    "true_love",
    "tm_words",
    "endure",
    "faith",
    "conscience",
    "mission",
    "nature",
    "nation",
]
MoodId = Literal["tired", "thankful", "worry", "lonely", "seeking", "relation", "restart", "joy"]
ReadingTime = Literal["dawn", "commute", "noon", "night"]
ReadingLength = Literal["short", "long"]
PersonalSource = Literal["user", "device"]

INTERESTS_MAX = 22  # 선택지 수
MOODS_MAX = 2  # 요즘 마음은 두 개까지(웹 MAX_MOODS)


class PersonalAnswers(BaseModel):
    """API-HD-126·127 응답. 저장한 답이 없으면 빈 목록·null·updated_at=null."""

    interests: list[InterestId]
    moods: list[MoodId]
    reading_time: ReadingTime | None
    reading_length: ReadingLength | None
    updated_at: datetime | None


class PersonalAnswersPut(BaseModel):
    """API-HD-127 본문. 답 전체를 바꾼다.

    - source=user: 보낸 값으로 바꾼다. 모두 비우면 저장한 답을 지운다.
    - source=device(로그인 전 기기에서 고른 답 올리기): 계정에 답이 이미 있으면 계정 값을 두고 보낸 값은 버린다.
    """

    model_config = ConfigDict(extra="forbid")

    interests: list[InterestId] = Field(default_factory=list, max_length=INTERESTS_MAX)
    moods: list[MoodId] = Field(default_factory=list, max_length=MOODS_MAX)
    reading_time: ReadingTime | None = None
    reading_length: ReadingLength | None = None
    source: PersonalSource = "user"

    @field_validator("interests", "moods")
    @classmethod
    def unique(cls, value: list[str]) -> list[str]:
        return list(dict.fromkeys(value))
