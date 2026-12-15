"""한 줄 기록 계약 (API-HD-113~117). 글 길이 한도는 웹 상수와 같다 — 오늘의 한 줄 NOTE_MAX, 마음 한 장 NOTE_MAX_LENGTH."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, StrictBool

DAILY_MAX = 200  # 웹 note/storage.ts NOTE_MAX
PRAY_MAX = 100  # 웹 personal/storage.ts NOTE_MAX_LENGTH
LIST_LIMIT = 30
LIST_LIMIT_MAX = 60

NoteKind = Literal["daily", "pray"]


class Note(BaseModel):
    id: uuid.UUID
    kind: NoteKind
    note_date: date  # 서비스 하루(KST 05시 기준)
    card_id: uuid.UUID | None  # pray 에서 본 말씀 카드. daily 는 항상 null
    text: str
    created_at: datetime
    updated_at: datetime


class DailyNoteInput(BaseModel):
    """API-HD-113 본문. 앞뒤 공백을 지운 글이 비면 그날 한 줄을 지운다.

    keep_existing=true(기기에 남은 예전 한 줄·비로그인 임시본 올리기)는 그날 한 줄이 이미 있으면 덮어쓰지 않는다.
    """

    text: str = Field(max_length=DAILY_MAX)
    keep_existing: StrictBool = False


class DailyNoteSaved(BaseModel):
    note: Note | None  # 지웠으면 null
    kept_existing: bool  # keep_existing 이고 이미 있어 그대로 둔 경우 true


class PrayNoteInput(BaseModel):
    """API-HD-115 본문. id 는 클라이언트가 만든다 — 같은 id 로 다시 보내면 새로 만들지 않고 있는 한 줄을 돌려준다."""

    id: uuid.UUID
    note_date: date
    card_id: uuid.UUID | None = None
    text: str = Field(min_length=1, max_length=PRAY_MAX)


class NoteList(BaseModel):
    """API-HD-114·116 note_date 내림차순(같은 날은 최근에 쓴 순). 더 있으면 next_before 로 다음 쪽을 부른다.
    limit 은 날짜 수다 — 한 날짜의 한 줄은 쪽을 나누지 않는다."""

    items: list[Note]
    next_before: date | None
