"""한 줄 기록 계약 (API-HD-113~117·146·147). 글 길이 한도는 웹 상수와 같다 — 오늘의 한 줄 NOTE_MAX, 마음 한 장 NOTE_MAX_LENGTH.
묵상 답(meditate)은 별도 모델이다 — daily·pray 목록 응답의 kind 를 넓히지 않는다."""

import uuid
from datetime import date, datetime
from typing import Literal

from pydantic import BaseModel, Field, StrictBool

DAILY_MAX = 200  # 웹 note/storage.ts NOTE_MAX
PRAY_MAX = 100  # 웹 personal/storage.ts NOTE_MAX_LENGTH
MEDITATE_MAX = 500  # 묵상 답 상한(2026-12-20 결정)
QUESTION_MAX = 200  # 요약 묵상 질문 한 개 상한(summary_external_text.py 와 같다)
QUESTION_INDEX_MAX = 4  # 요약 묵상 질문은 최대 5개(summary_schemas.py reflection_questions)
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


class MeditateNote(BaseModel):
    """AI 요약 묵상 질문의 답 한 건. question·volume·section_position 은 저장할 때의 값이라 요약이 바뀌어도 남는다."""

    id: uuid.UUID
    note_date: date  # 마지막으로 저장한 서비스 하루(KST 05시 기준)
    summary_id: uuid.UUID
    question_index: int
    question: str
    volume: str
    section_position: int | None
    text: str
    created_at: datetime
    updated_at: datetime


class MeditateNoteInput(BaseModel):
    """API-HD-146 본문. (summary_id, question_index) 마다 한 건을 덮어쓴다. 앞뒤 공백을 지운 글이 비면 그 답을 지운다."""

    summary_id: uuid.UUID
    question_index: int = Field(ge=0, le=QUESTION_INDEX_MAX)
    question: str = Field(min_length=1, max_length=QUESTION_MAX)
    volume: str = Field(min_length=1, max_length=512)
    section_position: int | None = Field(default=None, ge=0)
    text: str = Field(max_length=MEDITATE_MAX)


class MeditateNoteSaved(BaseModel):
    note: MeditateNote | None  # 지웠으면 null


class MeditateNoteList(BaseModel):
    """API-HD-147 NoteList 와 같은 쪽 나누기 — note_date 내림차순, limit 은 날짜 수."""

    items: list[MeditateNote]
    next_before: date | None
