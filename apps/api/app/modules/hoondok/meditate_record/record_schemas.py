"""네 단계 훈독 기록 계약 (API-HD-094·095·096) · 남긴 훈독 카드 (API-HD-107~111).

`MeditationProgress` 는 웹 `features/hoondok/meditate/progress.ts` 의 Progress v2 와 같은 모양이다.
웹 parseProgress 와 같은 규칙으로 단계(1~4)는 중복을 지우고 정렬하며, 밑줄은 중복을 지운다(순서 유지).
웹은 넘치는 값을 잘라 읽지만 서버는 잘라 저장하지 않고 422 로 거절한다(글 500자·밑줄 50개).
"""

import re
import uuid
from datetime import date, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, Field, StrictBool, field_validator

TEXT_MAX = 500  # 웹 textOf 와 같은 값
MARK_MAX = 50  # 웹 MARK_MAX 와 같은 값
OWN_CHOICE = 3  # 보기 0~2 는 관리자가 쓴 보기, 3 은 "내 말로 적기"
# 웹 marks.ts isMarkKey — "단락순번:시작-끝"(글자 범위) 또는 예전 "단락순번-문장순번"
_MARK_KEY = re.compile(r"^(\d{1,3}):(\d{1,5})-(\d{1,5})$|^(\d{1,3})-(\d{1,3})$")

Step = Annotated[int, Field(ge=1, le=4, strict=True)]
Choice = Annotated[int, Field(ge=0, le=OWN_CHOICE, strict=True)]
RecordSource = Literal["user", "guest"]
# 지난 기록에 실제 있는 것 — 밑줄 그음 · 한 줄 적음 · 실천 고름(적음) · 기도함
RecordKind = Literal["underline", "note", "practice", "prayer"]
CARD_SENTENCE_MAX = 2000  # 밑줄 한 덩이(단락 하나) 넉넉히 — 서버가 본문과 대조하므로 길이는 남용 방지용
HISTORY_LIMIT = 30
HISTORY_LIMIT_MAX = 60


def _steps(value: list[int]) -> list[int]:
    return sorted(set(value))


class MeditationChoice(BaseModel):
    find: Choice | None = None
    act: Choice | None = None


class MeditationLines(BaseModel):
    find: str = Field(default="", max_length=TEXT_MAX)
    act: str = Field(default="", max_length=TEXT_MAX)


class MeditationProgress(BaseModel):
    """웹 Progress v2. 알 수 없는 키는 버린다(웹 parseProgress 와 같다)."""

    v: Literal[2]
    at: Literal[0, 1, 2, 3, 4] = 0  # 지금(또는 마지막으로 멈춘) 단계. 0 이면 시작 전
    short: StrictBool = False
    completed: list[Step] = Field(default_factory=list, max_length=16)
    skipped: list[Step] = Field(default_factory=list, max_length=16)
    choice: MeditationChoice = Field(default_factory=MeditationChoice)
    lines: MeditationLines = Field(default_factory=MeditationLines)
    prayed: StrictBool = False
    finished: StrictBool = False
    marks: list[str] = Field(default_factory=list, max_length=MARK_MAX)

    @field_validator("v", "at", mode="before")
    @classmethod
    def no_bool(cls, value: object) -> object:
        # Literal 은 True 를 1 로 받아들이므로 막는다(웹 isStep 은 숫자만 단계로 본다)
        if isinstance(value, bool):
            raise ValueError("숫자여야 합니다")
        return value

    @field_validator("completed", "skipped")
    @classmethod
    def unique_sorted(cls, value: list[int]) -> list[int]:
        return _steps(value)

    @field_validator("marks")
    @classmethod
    def mark_keys(cls, value: list[str]) -> list[str]:
        for key in value:
            if not _MARK_KEY.match(key):
                raise ValueError("밑줄 위치 형식이 올바르지 않습니다")
        return list(dict.fromkeys(value))


class MeditationRecord(BaseModel):
    content_id: uuid.UUID
    open_date: date
    progress: MeditationProgress
    finished_at: datetime | None  # 처음 마친 시각. 다시 하기로 finished=false 가 돼도 남는다
    updated_at: datetime


class MyMeditationRecord(BaseModel):
    """API-HD-094 GET 오늘 편성된 글에 대한 내 기록. 없거나 오늘 편성이 없으면 record=null."""

    record: MeditationRecord | None


class MeditationRecordInput(BaseModel):
    """API-HD-094 PUT. 날짜는 받지 않는다 — 서버 훈독 날짜(오늘)로 정한다.

    source=user 는 덮어쓰고, source=guest(로그인 직후 비로그인 진행 올리기)는 오늘 이미 마친 기록이 있으면 덮어쓰지 않는다.
    """

    content_id: uuid.UUID
    progress: MeditationProgress
    source: RecordSource


class MeditationRecordSaved(BaseModel):
    record: MeditationRecord
    # source=guest 인데 오늘 이미 마친 기록이 있어 그대로 둔 경우 true
    kept_existing: bool
    # 이 요청 뒤 오늘 meditate 마침 기록(mission_logs)이 서버에 있으면 true
    completion_recorded: bool


class MeditationHistoryItem(BaseModel):
    open_date: date
    # 그날 글의 대표 원문 문장(draft.key_sentence). 글이 없어졌거나 원문 권리가 빠졌으면 null
    headline: str | None
    kinds: list[RecordKind]


class MeditationHistory(BaseModel):
    """API-HD-095 마친 기록만 open_date 내림차순. 더 있으면 next_before 로 다음 쪽을 부른다."""

    items: list[MeditationHistoryItem]
    next_before: date | None


class MeditationDay(BaseModel):
    """API-HD-096 하루 보기 — 화면에 바로 그리는 값. 글이 없어졌으면 원문에서 온 값(headline·source_label·underlines·choice_label·reread_href)은 비운다."""

    open_date: date
    headline: str | None
    source_label: str | None  # 책 이름·위치(location_label)
    underlines: list[str]  # 그은 밑줄의 원문 글귀
    choice_label: str | None  # 발견에서 고른 해설 보기 글
    note: str | None  # 발견에서 내 말로 적거나 보기 아래 덧붙인 글
    practice: str | None  # 적용에서 고르거나 적은 실천
    practice_note: str | None  # 적용에서 실천 보기를 고르고 덧붙인 글
    prayed: bool
    reread_href: str | None  # 그날 말씀을 다시 읽는 웹 경로(접두 없음)


# --- 남긴 훈독 카드 (API-HD-107~111) -------------------------------------------


class MeditationCardInput(BaseModel):
    """API-HD-107 본문. 문장은 그날 본문에 있어야 한다(밑줄 글귀 또는 대표 문장) — 서버가 대조하고 서버 쪽 글을 저장한다."""

    content_id: uuid.UUID
    sentence: str = Field(min_length=1, max_length=CARD_SENTENCE_MAX)
    include_vow: StrictBool = False  # 오늘의 다짐(적용 단계에서 고르거나 적은 실천)을 카드에 넣을지


class MeditationCard(BaseModel):
    """남긴 훈독 카드 한 장. 본인만 본다. 개수·합계는 주지 않는다."""

    record_id: uuid.UUID  # 이 카드의 식별자 — 네 단계 훈독 기록(ENT-HD-029) id
    open_date: date  # 훈독 날짜
    sentence: str
    include_vow: bool
    vow: str | None  # include_vow 이고 그날 실천이 있으면 그 글. 저장하지 않고 기록에서 만든다
    source_label: str  # 책 이름·위치(location_label)
    work_title: str  # 책 이름(표지 색)
    kept_at: datetime  # 처음 남긴 시각
    shared_at: datetime | None  # 처음 보낸 시각. null = 아직 보내지 않음
    collection_ids: list[uuid.UUID]  # 담긴 나만의 모음(담은 순)


class MeditationCardList(BaseModel):
    """API-HD-108 남긴 시각 최근 순."""

    items: list[MeditationCard]
