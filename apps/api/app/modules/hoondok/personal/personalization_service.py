"""책갈피 개인화 Service — 조회·전체 교체 (API-HD-093). AsyncSession 을 import 하지 않는다."""

import uuid

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import utcnow
from app.modules.hoondok.personal.personalization_repository import PersonalizationRepository
from app.modules.hoondok.personal.personalization_schemas import (
    INTEREST_IDS,
    MAX_MOODS,
    MOOD_IDS,
    PersonalizationInput,
    PersonalizationResponse,
)
from app.modules.hoondok.personalization_models import HoondokPersonalization


class PersonalizationService:
    def __init__(self, repo: PersonalizationRepository) -> None:
        self.repo = repo

    async def get(self, user_id: uuid.UUID) -> PersonalizationResponse:
        """행이 없으면 저장하지 않고 빈 값을 돌려준다."""
        row = await self.repo.get(user_id)
        if row is None:
            return PersonalizationResponse(interests=[], moods=[], updated_at=None)
        return self._to_response(row)

    async def put(self, user_id: uuid.UUID, data: PersonalizationInput) -> PersonalizationResponse:
        """전체 교체 upsert. 같은 계정이 동시에 처음 저장하면 먼저 들어간 행을 갱신한다."""
        row = await self.repo.get(user_id) or HoondokPersonalization(user_id=user_id)
        self._apply(row, data)
        try:
            saved = await self.repo.save(row)
        except IntegrityError:
            existing = await self.repo.get(user_id)
            if existing is None:
                raise
            self._apply(existing, data)
            saved = await self.repo.save(existing)
        return self._to_response(saved)

    @staticmethod
    def _apply(row: HoondokPersonalization, data: PersonalizationInput) -> None:
        row.interests = list(data.interests)
        row.moods = list(data.moods)
        row.updated_at = utcnow()

    @staticmethod
    def _to_response(row: HoondokPersonalization) -> PersonalizationResponse:
        # 선택지를 줄인 뒤에도 옛 id 가 응답 검증을 깨지 않게 지금 선택지만 돌려준다
        return PersonalizationResponse.model_validate(
            {
                "interests": [i for i in row.interests if i in INTEREST_IDS],
                "moods": [m for m in row.moods if m in MOOD_IDS][:MAX_MOODS],
                "updated_at": row.updated_at,
            }
        )
