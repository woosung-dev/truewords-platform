"""책갈피 개인화 계약 — API-HD-093 (docs/specs/api/hoondok-api.md).

선택지 id 는 웹 `apps/web/src/features/hoondok/personal/options.ts` 와 같다. 이름(표시 문구)은 웹이 갖고 서버는 id 만 검사한다.
선택지를 바꾸면 두 곳을 함께 고친다. 위기 선택지("많이 힘들어요")는 없앴으므로 받지 않는다.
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
]
MoodId = Literal["tired", "thankful", "worry", "lonely", "seeking", "relation", "restart", "joy"]

INTEREST_IDS: tuple[str, ...] = InterestId.__args__
MOOD_IDS: tuple[str, ...] = MoodId.__args__
MAX_MOODS = 2


def _unique(values: list[str]) -> list[str]:
    """같은 id 를 두 번 보내면 처음 것만 남긴다(순서 유지)."""
    return list(dict.fromkeys(values))


class PersonalizationInput(BaseModel):
    """API-HD-093 PUT — 부분 수정이 아니라 전체 교체다. 모르는 id·마음 세 개 이상은 422."""

    model_config = ConfigDict(extra="forbid")

    interests: list[InterestId] = Field(default_factory=list, max_length=len(INTEREST_IDS))
    moods: list[MoodId] = Field(default_factory=list, max_length=len(MOOD_IDS))

    @field_validator("interests")
    @classmethod
    def _dedupe_interests(cls, value: list[str]) -> list[str]:
        return _unique(value)

    @field_validator("moods")
    @classmethod
    def _dedupe_and_limit_moods(cls, value: list[str]) -> list[str]:
        moods = _unique(value)
        if len(moods) > MAX_MOODS:
            raise ValueError(f"요즘 마음은 {MAX_MOODS}개까지 고를 수 있습니다")
        return moods


class PersonalizationResponse(BaseModel):
    """API-HD-093. 고른 적이 없으면 빈 배열과 updated_at=null."""

    interests: list[InterestId]
    moods: list[MoodId]
    updated_at: datetime | None = None
