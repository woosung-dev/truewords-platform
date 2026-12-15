"""맞춤 첫 말씀 답 (API-HD-126~128) — 관심 주제·요즘 마음·읽는 때·읽는 분량.

- 로그인 사용자의 답은 서버가 원본이다. 본인 것만 읽고 쓴다. 책갈피 고르기 계산은 웹(기기)이 하고 여기서는 값만 둔다.
- 비로그인 답은 웹이 기기에 두고 로그인 때 source=device 로 한 번 올린다 — 계정에 답이 있으면 계정 값이 이긴다.
- 저장값은 읽을 때 다시 검증한다(목록 밖 값은 버린다). 값은 로그에 남기지 않는다.
"""

import uuid
from typing import get_args

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.modules.hoondok.personal.personal_repository import UserPersonalRepository
from app.modules.hoondok.personal.personal_schemas import (
    INTERESTS_MAX,
    MOODS_MAX,
    InterestId,
    MoodId,
    PersonalAnswers,
    PersonalAnswersPut,
    ReadingLength,
    ReadingTime,
)
from app.modules.hoondok.personal_models import UserPersonalRow

_INTERESTS: tuple[InterestId, ...] = get_args(InterestId)
_MOODS: tuple[MoodId, ...] = get_args(MoodId)
_TIMES: tuple[ReadingTime, ...] = get_args(ReadingTime)
_LENGTHS: tuple[ReadingLength, ...] = get_args(ReadingLength)


def _pick[T](raw: object, allowed: tuple[T, ...], limit: int) -> list[T]:
    """목록 밖 값·중복은 버린다(순서 유지)."""
    if not isinstance(raw, list):
        return []
    return [allowed[allowed.index(v)] for v in dict.fromkeys(raw) if v in allowed][:limit]


def _one[T](raw: object, allowed: tuple[T, ...]) -> T | None:
    return allowed[allowed.index(raw)] if raw in allowed else None


def _answers(row: UserPersonalRow | None) -> PersonalAnswers:
    if row is None:
        return PersonalAnswers(interests=[], moods=[], reading_time=None, reading_length=None, updated_at=None)
    return PersonalAnswers(
        interests=_pick(row.interests, _INTERESTS, INTERESTS_MAX),
        moods=_pick(row.moods, _MOODS, MOODS_MAX),
        reading_time=_one(row.reading_time, _TIMES),
        reading_length=_one(row.reading_length, _LENGTHS),
        updated_at=row.updated_at,
    )


def _has_answers(answers: PersonalAnswers | PersonalAnswersPut) -> bool:
    """하나라도 고른 칸이 있으면 답이 있다 — 빈 행이 나중 기기 값 올리기를 막지 않게 한다."""
    return bool(answers.interests or answers.moods or answers.reading_time or answers.reading_length)


class UserPersonalService:
    def __init__(self, repo: UserPersonalRepository) -> None:
        self.repo = repo

    async def mine(self, user_id: uuid.UUID) -> PersonalAnswers:
        return _answers(await self.repo.get(user_id))

    async def put(self, user_id: uuid.UUID, data: PersonalAnswersPut) -> PersonalAnswers:
        try:
            return await self._put(user_id, data)
        except IntegrityError:
            # 두 탭이 첫 행을 동시에 만든 경우 — 되돌리고 한 번 다시 한다(그때는 있는 행을 읽는다)
            await self.repo.rollback()
            return await self._put(user_id, data)

    async def _put(self, user_id: uuid.UUID, data: PersonalAnswersPut) -> PersonalAnswers:
        row = await self.repo.get(user_id, for_update=True)
        current = _answers(row)
        if data.source == "device" and _has_answers(current):
            # 계정 값이 이긴다 — 기기 값은 버린다(바꾼 것 없이 잠금만 푼다)
            await self.repo.commit()
            return current
        if not _has_answers(data):
            if row is not None:
                await self.repo.delete_for_user(user_id)
            await self.repo.commit()
            return _answers(None)
        now = utcnow()
        if row is None:
            row = UserPersonalRow(user_id=user_id, interests=[], moods=[], created_at=now)
        # 새 목록으로 바꿔 넣는다 — JSON 칸은 제자리 변경을 감지하지 못한다
        row.interests = list(data.interests)
        row.moods = list(data.moods)
        row.reading_time = data.reading_time
        row.reading_length = data.reading_length
        row.updated_at = now
        self.repo.add(row)
        await self.repo.commit()
        return _answers(row)

    async def clear(self, user_id: uuid.UUID) -> None:
        await self.repo.delete_for_user(user_id)
        await self.repo.commit()
