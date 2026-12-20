"""한 줄 기록 (API-HD-113~117·146·147).

- 로그인 사용자가 적은 오늘의 한 줄(daily)·마음 한 장 한 줄(pray)의 원본은 서버다. 본인 것만 읽고 지운다(남의 것은 404).
- 날짜는 클라이언트가 보낸다(기기에 남은 예전 한 줄을 올리는 경로가 있다). 서비스 오늘보다 뒤거나 NOTE_DATE_MIN 보다 앞이면 거절한다.
- daily 는 하루 1건이고 덮어쓴다. 빈 글이면 지운다. keep_existing 이면 이미 있는 한 줄을 그대로 둔다(서버 우선).
- pray 는 쓸 때마다 쌓인다. 클라이언트가 만든 id 로 재전송을 한 건으로 묶는다.
- meditate(AI 요약 묵상 질문의 답)는 (요약, 질문 번호)마다 한 건을 덮어쓴다. 빈 글이면 지운다. 날짜는 서버가 정한다
  — 마지막으로 저장한 서비스 하루. 질문·권·장 위치는 클라이언트가 보낸 화면 값을 스냅숏으로 둔다(요약을 다시 읽지 않는다).
- 본문은 로그·오류 메시지에 싣지 않는다.
"""

import uuid
from collections.abc import Callable
from datetime import date

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.hoondok.note_models import HoondokNote
from app.modules.hoondok.notes.notes_repository import NoteRepository
from app.modules.hoondok.notes.notes_schemas import (
    DailyNoteInput,
    DailyNoteSaved,
    MeditateNote,
    MeditateNoteInput,
    MeditateNoteList,
    MeditateNoteSaved,
    Note,
    NoteKind,
    NoteList,
    PrayNoteInput,
)

# 서비스를 열기 전 날짜는 기기에도 있을 수 없다 — 넉넉히 잡은 하한
NOTE_DATE_MIN = date(2025, 1, 1)
BAD_DATE = "한 줄을 남길 수 없는 날짜예요"
NO_NOTE = "한 줄이 없어요"
ID_TAKEN = "이미 쓰인 id 예요"


def _note(row: HoondokNote) -> Note:
    return Note.model_validate(row, from_attributes=True)


def _meditate(row: HoondokNote) -> MeditateNote:
    return MeditateNote.model_validate(row, from_attributes=True)


class NoteService:
    def __init__(self, repo: NoteRepository, today_fn: Callable[[], date] = today_kst) -> None:
        self.repo = repo
        self.today_fn = today_fn

    def _check_date(self, note_date: date) -> None:
        if not NOTE_DATE_MIN <= note_date <= self.today_fn():
            raise InvalidError(BAD_DATE)

    async def save_daily(self, user_id: uuid.UUID, note_date: date, data: DailyNoteInput) -> DailyNoteSaved:
        self._check_date(note_date)
        try:
            return await self._save_daily(user_id, note_date, data)
        except IntegrityError:
            # 같은 날 첫 한 줄을 동시에 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._save_daily(user_id, note_date, data)

    async def _save_daily(self, user_id: uuid.UUID, note_date: date, data: DailyNoteInput) -> DailyNoteSaved:
        row = await self.repo.daily_on(user_id, note_date)
        if row is not None and data.keep_existing:
            return DailyNoteSaved(note=_note(row), kept_existing=True)
        text = data.text.strip()
        if not text:
            if row is not None:
                await self.repo.remove(row)
                await self.repo.commit()
            return DailyNoteSaved(note=None, kept_existing=False)
        now = utcnow()
        if row is None:
            row = HoondokNote(user_id=user_id, kind="daily", note_date=note_date, text=text, created_at=now)
        row.text = text
        row.updated_at = now
        self.repo.add(row)
        await self.repo.commit()
        return DailyNoteSaved(note=_note(row), kept_existing=False)

    async def add_pray(self, user_id: uuid.UUID, data: PrayNoteInput) -> Note:
        self._check_date(data.note_date)
        text = data.text.strip()
        if not text:
            raise InvalidError(NO_NOTE)
        existing = await self.repo.get(data.id)
        if existing is not None:
            if existing.user_id != user_id or existing.kind != "pray":
                raise ConflictError(ID_TAKEN)
            return _note(existing)
        row = HoondokNote(
            id=data.id, user_id=user_id, kind="pray", note_date=data.note_date, card_id=data.card_id, text=text
        )
        self.repo.add(row)
        try:
            await self.repo.commit()
        except IntegrityError:
            # 같은 id 를 동시에 보낸 경우 — 먼저 들어간 행을 돌려준다
            await self.repo.rollback()
            existing = await self.repo.get(data.id)
            if existing is None or existing.user_id != user_id:
                raise ConflictError(ID_TAKEN) from None
            return _note(existing)
        return _note(row)

    async def save_meditate(self, user_id: uuid.UUID, data: MeditateNoteInput) -> MeditateNoteSaved:
        try:
            return await self._save_meditate(user_id, data)
        except IntegrityError:
            # 같은 질문의 첫 답을 동시에 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._save_meditate(user_id, data)

    async def _save_meditate(self, user_id: uuid.UUID, data: MeditateNoteInput) -> MeditateNoteSaved:
        row = await self.repo.meditate_of(user_id, data.summary_id, data.question_index)
        text = data.text.strip()
        if not text:
            if row is not None:
                await self.repo.remove(row)
                await self.repo.commit()
            return MeditateNoteSaved(note=None)
        now = utcnow()
        if row is None:
            row = HoondokNote(
                user_id=user_id,
                kind="meditate",
                note_date=self.today_fn(),
                summary_id=data.summary_id,
                question_index=data.question_index,
                text=text,
                created_at=now,
            )
        row.note_date = self.today_fn()
        row.question = data.question
        row.volume = data.volume
        row.section_position = data.section_position
        row.text = text
        row.updated_at = now
        self.repo.add(row)
        await self.repo.commit()
        return MeditateNoteSaved(note=_meditate(row))

    async def list_meditate(
        self,
        user_id: uuid.UUID,
        volume: str | None,
        summary_id: uuid.UUID | None,
        before: date | None,
        limit: int,
    ) -> MeditateNoteList:
        days = await self.repo.days(user_id, "meditate", before, limit + 1, volume, summary_id)
        more = len(days) > limit
        days = days[:limit]
        rows = await self.repo.on_days(user_id, "meditate", days, volume, summary_id) if days else []
        return MeditateNoteList(items=[_meditate(r) for r in rows], next_before=days[-1] if more else None)

    async def list(self, user_id: uuid.UUID, kind: NoteKind, before: date | None, limit: int) -> NoteList:
        days = await self.repo.days(user_id, kind, before, limit + 1)
        more = len(days) > limit
        days = days[:limit]
        rows = await self.repo.on_days(user_id, kind, days) if days else []
        return NoteList(items=[_note(r) for r in rows], next_before=days[-1] if more else None)

    async def remove(self, user_id: uuid.UUID, note_id: uuid.UUID) -> None:
        row = await self.repo.get(note_id)
        if row is None or row.user_id != user_id:
            raise NotFoundError(NO_NOTE)
        await self.repo.remove(row)
        await self.repo.commit()
