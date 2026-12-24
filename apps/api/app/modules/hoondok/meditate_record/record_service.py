"""네 단계 훈독 기록 (API-HD-094).

- 로그인 사용자의 진행 원본은 서버다. 날짜는 서버 훈독 날짜(`today_kst`, KST 05시 기준)이고 오늘 편성된 글에만 쓴다.
- source=user 는 덮어쓴다. source=guest(로그인 직후 비로그인 진행 올리기)는 오늘 기록이 이미 마친 상태면 그대로 둔다.
- 저장 결과가 훈독을 마친 상태(D4: 마침 + 새김을 건너뛰지 않고 마침 + 기도)이고 오늘 meditate 마침 기록이 없으면
  같은 트랜잭션에서 mission_logs 에 남긴다(이미 있으면 그대로). 새김이나 기도 없이 마친 옛 클라이언트 저장은 기록만 하고 별은 켜지 않는다.
  다시 하기로 finished=false 가 돼도 마침 기록·finished_at 은 지우지 않는다.
- 진행 본문(밑줄·고른 답·적은 글)은 로그·감사 기록에 남기지 않는다.
- 지난 기록(API-HD-095·096)은 마친 기록(finished_at 있음)만 보인다. 같은 날 기록이 둘이면(편성이 바뀐 날) 마친 시각이 늦은 1건이다.
  고른 답·적은 글·실천은 그 단계를 마쳤을(completed) 때만 보인다. 보기를 고르고 덧붙여 적은 글도 함께 보인다. 원문(대표 문장·밑줄·다시 읽기)은
  오늘 훈독과 같은 권리 기준(천성경 허용 + 전문 공개)을 넘을 때만 보인다.
- 남긴 훈독 카드(API-HD-107~111)는 기록 한 건에 한 장이다. 오늘 마친 기록에만 남기고, 문장은 그날 본문의 밑줄 글귀나
  원문 인용 검사를 넘은 대표 문장 중 하나여야 한다(클라이언트 문장을 그대로 믿지 않고 서버 쪽 글을 저장한다).
  다짐은 저장하지 않고 기록의 실천에서 만든다. 글이 지워졌거나 원문 권리가 빠진 카드는 목록·모음에서 뺀다.
  카드 문장·다짐은 로그·오류 메시지에 싣지 않는다.
"""

import uuid
from collections.abc import Callable
from datetime import date
from urllib.parse import quote

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.hoondok.ai_daily_models import AiDailyContent
from app.modules.hoondok.content_admin.ai_daily_text import chapter_range
from app.modules.hoondok.content_admin.scripture_toc import toc_entry
from app.modules.hoondok.meditate_record.record_repository import MeditationRecordRepository
from app.modules.hoondok.meditate_record.record_schemas import (
    OWN_CHOICE,
    MeditationCard,
    MeditationCardInput,
    MeditationCardList,
    MeditationDay,
    MeditationHistory,
    MeditationHistoryItem,
    MeditationProgress,
    MeditationRecord,
    MeditationRecordInput,
    MeditationRecordSaved,
    MyMeditationRecord,
    RecordKind,
)
from app.modules.hoondok.meditate_record.record_text import marked_texts
from app.modules.hoondok.meditate_record_models import MeditationRecordRow
from app.modules.hoondok.models import MissionLog
from app.modules.hoondok.practice.repository import MissionLogRepository
from app.modules.identity.models import User

NOT_TODAY = "오늘 훈독만 저장할 수 있어요"
NO_RECORD = "마친 훈독 기록이 없어요"
NOT_FINISHED = "마친 훈독에만 카드를 남길 수 있어요"
NOT_IN_TEXT = "그날 말씀에 있는 문장만 카드에 남길 수 있어요"
NO_VOW = "카드에 넣을 다짐이 없어요"
NO_CARD = "남긴 카드가 없어요"
MISSION_KIND = "meditate"


def _finished(row: MeditationRecordRow) -> bool:
    return row.progress.get("finished") is True


def _hoondok_done(row: MeditationRecordRow) -> bool:
    """훈독을 했다(D4) = 마침 + 새김(1단계)을 마치고 건너뛰지 않음 + 기도했어요. 웹 progress.isHoondokDone 과 같은 규칙."""
    progress = row.progress
    completed = progress.get("completed") or []
    skipped = progress.get("skipped") or []
    return _finished(row) and 1 in completed and 1 not in skipped and progress.get("prayed") is True


def _record(row: MeditationRecordRow) -> MeditationRecord:
    return MeditationRecord(
        content_id=row.content_id,
        open_date=row.open_date,
        progress=MeditationProgress.model_validate(row.progress),
        finished_at=row.finished_at,
        updated_at=row.updated_at,
    )


def _latest_per_day(rows: list[MeditationRecordRow]) -> dict[date, MeditationRecordRow]:
    """같은 날 기록이 여럿이면 마친 시각이 늦은 1건(같으면 id 큰 쪽 — 결과를 고정한다)."""
    picked: dict[date, MeditationRecordRow] = {}
    for row in sorted(rows, key=lambda r: (r.finished_at, r.id)):
        picked[row.open_date] = row
    return picked


def _picked(progress: MeditationProgress, content: AiDailyContent | None, kind: str) -> tuple[str | None, str | None]:
    """(고른 보기 글, 내 말로 적은 글). 웹 choiceText 와 같이 '내 말로 적기'를 골랐을 때만 적은 글을 쓴다."""
    step = 2 if kind == "find" else 3
    choice = getattr(progress.choice, kind)
    if step not in progress.completed or choice is None:
        return None, None
    if choice == OWN_CHOICE:
        return None, getattr(progress.lines, kind).strip() or None
    options = ((content.draft or {}) if content else {}).get("discover_options" if kind == "find" else "apply_missions")
    if isinstance(options, list) and choice < len(options) and isinstance(options[choice], str):
        return options[choice], None
    return None, None


def _added_line(progress: MeditationProgress, kind: str) -> str | None:
    """보기를 고른 뒤 그 아래 덧붙여 적은 글. '내 말로 적기'로 적은 글은 _picked 가 돌려준다. 카드 다짐에는 쓰지 않는다."""
    step = 2 if kind == "find" else 3
    if step not in progress.completed or getattr(progress.choice, kind) == OWN_CHOICE:
        return None
    return getattr(progress.lines, kind).strip() or None


def _card_sentences(row: MeditationRecordRow, content: AiDailyContent) -> list[str]:
    """카드에 넣을 수 있는 문장 — 그은 밑줄 글귀 + 원문 인용 검사를 넘은 대표 문장(웹 마침 화면의 후보와 같은 출처)."""
    progress = MeditationProgress.model_validate(row.progress)
    found = marked_texts(content.source_paragraphs, progress.marks)
    key = (content.draft or {}).get("key_sentence")
    if content.quote_ok and isinstance(key, str) and key.strip():
        found.append(key.strip())
    return found


def _vow(row: MeditationRecordRow, content: AiDailyContent) -> str | None:
    """오늘의 다짐 = 적용 단계에서 고르거나 적은 실천(웹 마침 화면 act 와 같다)."""
    option, own = _picked(MeditationProgress.model_validate(row.progress), content, "act")
    return option or own


class _Day:
    """기록 한 건을 화면 값으로 푼다. content 는 원문을 보여도 되는 글일 때만 받는다."""

    def __init__(self, row: MeditationRecordRow, content: AiDailyContent | None) -> None:
        progress = MeditationProgress.model_validate(row.progress)
        draft = (content.draft or {}) if content else {}
        headline = draft.get("key_sentence")
        # 지난 날짜 글은 관리자가 원문과 다른 문장으로 고칠 수 있다 — 원문 인용 검사를 넘은 대표 문장만 쓴다
        quoted = content is not None and content.quote_ok
        self.headline = headline if quoted and isinstance(headline, str) and headline.strip() else None
        self.underlines = marked_texts(content.source_paragraphs, progress.marks) if content else []
        self.choice_label, own_note = _picked(progress, content, "find")
        self.note = own_note or _added_line(progress, "find")
        option, own = _picked(progress, content, "act")
        self.practice = option or own
        self.practice_note = _added_line(progress, "act")
        self.prayed = progress.prayed

    def kinds(self) -> list[RecordKind]:
        found: list[tuple[RecordKind, object]] = [
            ("underline", self.underlines),
            ("note", self.choice_label or self.note),  # 발견 — 고른 보기든 내 말이든
            ("practice", self.practice or self.practice_note),
            ("prayer", self.prayed),
        ]
        return [kind for kind, value in found if value]


class MeditationRecordService:
    def __init__(
        self,
        repo: MeditationRecordRepository,
        missions: MissionLogRepository,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        # 두 리포는 같은 세션을 쓴다 — 기록과 마침 기록이 한 번의 커밋으로 묶인다.
        self.repo = repo
        self.missions = missions
        self.today_fn = today_fn

    async def mine(self, user: User) -> MyMeditationRecord:
        today = self.today_fn()
        content_id = await self.repo.scheduled_content(today)
        row = await self.repo.get_mine(user.id, today, content_id) if content_id else None
        return MyMeditationRecord(record=_record(row) if row else None)

    async def save(self, user: User, data: MeditationRecordInput) -> MeditationRecordSaved:
        # 롤백하면 세션의 객체가 만료되므로(같은 요청 세션의 user 포함) id 를 먼저 꺼내 둔다
        user_id = user.id
        today = self.today_fn()
        if await self.repo.scheduled_content(today) != data.content_id:
            raise ConflictError(NOT_TODAY)
        try:
            return await self._save(user_id, today, data)
        except IntegrityError:
            # 같은 사용자의 동시 저장이 첫 행이나 마침 기록을 먼저 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._save(user_id, today, data)

    async def _save(self, user_id: uuid.UUID, today: date, data: MeditationRecordInput) -> MeditationRecordSaved:
        row = await self.repo.get_mine(user_id, today, data.content_id, for_update=True)
        kept = data.source == "guest" and row is not None and _finished(row)
        if not kept:
            now = utcnow()
            if row is None:
                row = MeditationRecordRow(user_id=user_id, content_id=data.content_id, open_date=today, progress={})
            row.progress = data.progress.model_dump(mode="json")
            if data.progress.finished and row.finished_at is None:
                row.finished_at = now
            row.updated_at = now
            self.repo.add(row)
        assert row is not None
        recorded = MISSION_KIND in await self.missions.kinds_on(user_id, today)
        if not recorded and _hoondok_done(row):
            self.missions.stage(MissionLog(user_id=user_id, mission_date=today, kind=MISSION_KIND))
            recorded = True
        await self.repo.commit()
        return MeditationRecordSaved(record=_record(row), kept_existing=kept, completion_recorded=recorded)

    async def _readable(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, AiDailyContent]:
        """원문을 보여도 되는 글만 — 오늘 훈독(API ai-daily/today)과 같은 권리 기준. 글이 없어졌으면 빠진다."""
        return {cid: content for cid, (content, _) in (await self._readable_titled(ids)).items()}

    async def _reread_href(self, content: AiDailyContent) -> str | None:
        """그 글이 속한 장 첫머리의 원문 보기 주소. 목차가 맞지 않으면 None."""
        entry = toc_entry(content.toc_slug)
        if entry is None:
            return None
        sections = await self.repo.sections(content.volume)
        span = chapter_range(sections, entry)
        found = next((s for s in sections if span and (s.start_chunk_index, s.end_chunk_index) == span), None)
        return f"/words/{quote(content.volume, safe='')}?section={found.position}" if found else None

    async def history(self, user: User, before: date | None, limit: int) -> MeditationHistory:
        days = await self.repo.finished_days(user.id, before, limit + 1)
        more = len(days) > limit
        days = days[:limit]
        rows = _latest_per_day(await self.repo.finished_on(user.id, days)) if days else {}
        contents = await self._readable({row.content_id for row in rows.values()})
        items = []
        for day in days:
            view = _Day(rows[day], contents.get(rows[day].content_id))
            items.append(MeditationHistoryItem(open_date=day, headline=view.headline, kinds=view.kinds()))
        return MeditationHistory(items=items, next_before=days[-1] if more else None)

    async def day(self, user: User, open_date: date) -> MeditationDay:
        row = _latest_per_day(await self.repo.finished_on(user.id, [open_date])).get(open_date)
        if row is None:
            raise NotFoundError(NO_RECORD)
        content = (await self._readable({row.content_id})).get(row.content_id)
        view = _Day(row, content)
        return MeditationDay(
            open_date=open_date,
            headline=view.headline,
            source_label=content.location_label if content else None,
            underlines=view.underlines,
            choice_label=view.choice_label,
            note=view.note,
            practice=view.practice,
            practice_note=view.practice_note,
            prayed=view.prayed,
            reread_href=await self._reread_href(content) if content else None,
        )

    # --- 남긴 훈독 카드 (API-HD-107~111) ------------------------------------------

    async def woven_lines(self, user_id: uuid.UUID, days: list[date]) -> dict[date, tuple[str, str]]:
        """이번 주 책갈피에 엮인 줄(API-HD-134·137) — 날마다 마친 기록 1건의 (남긴 카드 문장, 없으면 첫 밑줄, 책 이름).

        원문 권리가 없거나 글이 없어진 날, 밑줄이 없는 날은 빠진다(그날은 별만 켜진다).
        """
        rows = _latest_per_day(await self.repo.finished_on(user_id, days)) if days else {}
        contents = await self._readable_titled({row.content_id for row in rows.values()})
        lines: dict[date, tuple[str, str]] = {}
        for day, row in rows.items():
            readable = contents.get(row.content_id)
            if readable is None:
                continue
            content, title = readable
            marked = marked_texts(content.source_paragraphs, MeditationProgress.model_validate(row.progress).marks)
            line = row.card_sentence or (marked[0] if marked else None)
            if line:
                lines[day] = (line, title)
        return lines

    async def _readable_titled(self, ids: set[uuid.UUID]) -> dict[uuid.UUID, tuple[AiDailyContent, str]]:
        """_readable 이 쓰는 권리 기준 + 책 이름(content_rights.work_title)."""
        contents = await self.repo.contents(ids)
        titles: dict[str, str | None] = {}
        for volume in {c.volume for c in contents.values()}:
            right = await self.repo.right_for(volume)
            ok = right is not None and right.allows_full_text
            titles[volume] = right.work_title if ok and right is not None else None
        out: dict[uuid.UUID, tuple[AiDailyContent, str]] = {}
        for cid, content in contents.items():
            title = titles[content.volume]
            if title is not None and content.draft:
                out[cid] = (content, title)
        return out

    async def keep_card(self, user: User, data: MeditationCardInput) -> MeditationCard:
        """API-HD-107 오늘 마친 기록에 카드를 남기거나 고친다(멱등). 남긴 시각·건넨 시각은 처음 값을 유지한다."""
        user_id = user.id
        today = self.today_fn()
        if await self.repo.scheduled_content(today) != data.content_id:
            raise ConflictError(NOT_TODAY)
        row = await self.repo.get_mine(user_id, today, data.content_id, for_update=True)
        if row is None or row.finished_at is None:
            raise ConflictError(NOT_FINISHED)
        readable = (await self._readable_titled({row.content_id})).get(row.content_id)
        wanted = data.sentence.strip()
        sentence = next((s for s in _card_sentences(row, readable[0]) if s == wanted), None) if readable else None
        if readable is None or sentence is None:
            raise InvalidError(NOT_IN_TEXT)
        if data.include_vow and _vow(row, readable[0]) is None:
            raise InvalidError(NO_VOW)
        # 하루 한 장 — 그날 편성이 바뀌어 기록이 둘이면 다른 기록의 카드는 내린다(같은 커밋)
        for other in await self.repo.kept_cards(user_id, today):
            if other.id != row.id:
                await self._clear_card(user_id, other)
        row.card_sentence = sentence
        row.card_include_vow = data.include_vow
        if row.card_kept_at is None:
            row.card_kept_at = utcnow()
        self.repo.add(row)
        await self.repo.commit()
        return _card(row, *readable, (await self.repo.collection_ids_by_record(user_id)).get(row.id, []))

    async def cards(self, user_id: uuid.UUID) -> MeditationCardList:
        """API-HD-108 남긴 카드, 남긴 시각 최근 순. 글이 없어졌거나 원문 권리가 빠진 카드는 뺀다."""
        rows = await self.repo.kept_cards(user_id)
        readable = await self._readable_titled({row.content_id for row in rows})
        in_collections = await self.repo.collection_ids_by_record(user_id)
        return MeditationCardList(
            items=[
                _card(row, *readable[row.content_id], in_collections.get(row.id, []))
                for row in rows
                if row.content_id in readable
            ]
        )

    async def remove_card(self, user_id: uuid.UUID, record_id: uuid.UUID) -> None:
        """API-HD-109 남기지 않기 — 카드 칼럼을 비우고 담긴 모음 항목도 함께 뺀다(한 커밋). 남긴 카드가 없어도 성공."""
        row = await self.repo.get_own(user_id, record_id)
        if row is None:
            raise NotFoundError(NO_CARD)
        await self._clear_card(user_id, row)
        await self.repo.commit()

    async def _clear_card(self, user_id: uuid.UUID, row: MeditationRecordRow) -> None:
        """카드 칼럼을 비우고 담긴 모음 항목을 뺀다. 커밋하지 않는다."""
        await self.repo.remove_from_collections(user_id, row.id)
        row.card_sentence = None
        row.card_include_vow = False
        row.card_kept_at = None
        row.card_shared_at = None
        self.repo.add(row)

    async def mark_card_shared(self, user_id: uuid.UUID, record_id: uuid.UUID) -> MeditationCard:
        """API-HD-110 건넴 표시. 처음 건넨 시각을 유지한다(책갈피 API-HD-050 과 같은 규칙)."""
        card = next((c for c in (await self.cards(user_id)).items if c.record_id == record_id), None)
        row = await self.repo.get_own(user_id, record_id) if card else None
        if card is None or row is None:
            raise NotFoundError(NO_CARD)
        if row.card_shared_at is None:
            row.card_shared_at = utcnow()
            self.repo.add(row)
            await self.repo.commit()
        return card.model_copy(update={"shared_at": row.card_shared_at})


def _card(
    row: MeditationRecordRow, content: AiDailyContent, work_title: str, collection_ids: list[uuid.UUID]
) -> MeditationCard:
    sentence, kept_at = row.card_sentence, row.card_kept_at
    assert sentence is not None and kept_at is not None  # 남긴 카드만 부른다
    return MeditationCard(
        record_id=row.id,
        open_date=row.open_date,
        sentence=sentence,
        include_vow=row.card_include_vow,
        vow=_vow(row, content) if row.card_include_vow else None,
        source_label=content.location_label,
        work_title=work_title,
        kept_at=kept_at,
        shared_at=row.card_shared_at,
        collection_ids=collection_ids,
    )
