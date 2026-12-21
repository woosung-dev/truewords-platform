"""공식 정성 (ENT-HD-038, DEC-PWA-038) — 관리자 등록·수정(API-HD-129~131), 공개 조회(API-HD-132), 함께하기(API-HD-133).

상태(예정·진행·마침)는 저장하지 않고 날짜로 계산한다. 날짜가 겹치는 공식 정성은 하나만 둔다(동시 진행 1개).
참여는 jeongseong_periods 행(official_id)으로 남기고, 바깥에는 익명 숫자만 낸다.
기준 인원 미만은 null — 함께 읽기(API-HD-029)와 같은 HOONDOK_TOGETHER_MIN_COUNT(기본 10, DEC-PWA-040)를 쓴다.
정성 말씀은 따로 편성하지 않는다 — 그날의 공통 훈독 그대로(D22).
"""

import uuid
from collections.abc import Callable
from datetime import date, timedelta

from sqlalchemy.exc import IntegrityError

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, InvalidError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.models import JeongseongPeriod, OfficialJeongseong
from app.modules.hoondok.official.official_repository import OfficialJeongseongRepository
from app.modules.hoondok.official.official_schemas import (
    OfficialJeongseongAdminItem,
    OfficialJeongseongAdminListResponse,
    OfficialJeongseongCreate,
    OfficialJeongseongCurrentResponse,
    OfficialJeongseongPublic,
    OfficialJeongseongUpdate,
    OfficialState,
)
from app.modules.hoondok.practice.jeongseong import official_day, period_end
from app.modules.hoondok.practice.schemas import JEONGSEONG_MAX_DAYS, JeongseongOfficialPeriod
from app.modules.hoondok.practice.service import JeongseongService

NOT_FOUND = "공식 정성을 찾을 수 없어요"
OVERLAP = "기간이 겹치는 공식 정성이 있어요"
LOCKED = "시작한 공식 정성은 이름과 소개만 바꿀 수 있어요"


def official_state(official: OfficialJeongseong, today: date) -> OfficialState:
    if today < official.started_on:
        return "upcoming"
    if today > period_end(official.started_on, official.duration_days):
        return "ended"
    return "ongoing"


def pick_current(rows: list[OfficialJeongseong], today: date) -> OfficialJeongseong | None:
    """진행 중인 것, 없으면 가장 가까운 예정. rows 는 시작일 순."""
    ongoing = next((r for r in rows if official_state(r, today) == "ongoing"), None)
    return ongoing or next((r for r in rows if official_state(r, today) == "upcoming"), None)


class OfficialJeongseongService:
    def __init__(
        self,
        repo: OfficialJeongseongRepository,
        jeongseong: JeongseongService,
        *,
        min_count: int,
        today_fn: Callable[[], date] = today_kst,
    ) -> None:
        self.repo = repo
        self.jeongseong = jeongseong
        self.min_count = min_count  # 이보다 적으면 공개 응답에 숫자를 내지 않는다
        self.today_fn = today_fn

    # --- 관리자 (API-HD-129~131) ------------------------------------------------

    async def admin_list(self) -> OfficialJeongseongAdminListResponse:
        today = self.today_fn()
        rows = await self.repo.list_all()
        counts = await self.repo.participant_counts([r.id for r in rows])
        return OfficialJeongseongAdminListResponse(
            items=[self._admin_item(r, today, counts.get(r.id, 0)) for r in rows]
        )

    async def create(
        self, data: OfficialJeongseongCreate, audit: AdminService, actor_id: uuid.UUID
    ) -> OfficialJeongseongAdminItem:
        today = self.today_fn()
        if data.started_on < today:
            raise InvalidError(detail="시작일은 오늘부터 고를 수 있어요")
        await self._check_overlap(data.started_on, data.duration_days, None)
        official = OfficialJeongseong(**data.model_dump(), created_by=actor_id, updated_by=actor_id)
        await self.repo.save(official)
        await audit.log_audit(
            admin_user_id=actor_id,
            action="official_jeongseong.create",
            target_table="official_jeongseongs",
            target_id=official.id,
            changes=data.model_dump(mode="json"),
        )
        return self._admin_item(official, today, 0)

    async def update(
        self, official_id: uuid.UUID, data: OfficialJeongseongUpdate, audit: AdminService, actor_id: uuid.UUID
    ) -> OfficialJeongseongAdminItem:
        today = self.today_fn()
        official = await self.repo.get(official_id)
        if official is None:
            raise NotFoundError(detail=NOT_FOUND)
        changes = data.model_dump(exclude_unset=True)
        for key in ("name", "intro", "started_on", "duration_days"):
            if key in changes and changes[key] is None:
                raise InvalidError(detail="비울 수 없는 값이에요")
        # 바뀌는 값만 본다 — 같은 값을 다시 보내는 폼은 막지 않는다.
        changed = {k: v for k, v in changes.items() if getattr(official, k) != v}
        locked = {"started_on", "duration_days", "notice_url"} & changed.keys()
        if locked and today >= official.started_on:
            raise ConflictError(detail=LOCKED)
        if {"started_on", "duration_days"} & changed.keys():
            started_on = changed.get("started_on", official.started_on)
            duration_days = changed.get("duration_days", official.duration_days)
            if started_on < today:
                raise InvalidError(detail="시작일은 오늘부터 고를 수 있어요")
            await self._check_overlap(started_on, duration_days, official.id)
        if changed:
            for key, value in changed.items():
                setattr(official, key, value)
            official.updated_by = actor_id
            official.updated_at = utcnow()
            await self.repo.save(official)
            if {"name", "started_on", "duration_days"} & changed.keys():
                await self.repo.sync_participants(official)
            await audit.log_audit(
                admin_user_id=actor_id,
                action="official_jeongseong.update",
                target_table="official_jeongseongs",
                target_id=official.id,
                changes=data.model_dump(mode="json", include=set(changed)),
            )
        counts = await self.repo.participant_counts([official.id])
        return self._admin_item(official, today, counts.get(official.id, 0))

    async def _check_overlap(self, started_on: date, duration_days: int, exclude: uuid.UUID | None) -> None:
        end_on = period_end(started_on, duration_days)
        # 기간은 최대 365일 — 이보다 앞서 시작한 행은 겹칠 수 없다.
        for row in await self.repo.list_starting_since(started_on - timedelta(days=JEONGSEONG_MAX_DAYS)):
            if row.id == exclude:
                continue
            if row.started_on <= end_on and started_on <= period_end(row.started_on, row.duration_days):
                raise ConflictError(detail=OVERLAP)

    def _admin_item(self, official: OfficialJeongseong, today: date, participants: int) -> OfficialJeongseongAdminItem:
        return OfficialJeongseongAdminItem(
            id=official.id,
            name=official.name,
            intro=official.intro,
            started_on=official.started_on,
            duration_days=official.duration_days,
            end_on=period_end(official.started_on, official.duration_days),
            notice_url=official.notice_url,
            state=official_state(official, today),
            today_day=official_day(official.started_on, official.duration_days, today),
            participants=participants,
            created_at=official.created_at,
            updated_at=official.updated_at,
        )

    # --- 공개 (API-HD-132) ----------------------------------------------------------

    async def _current(self, today: date) -> OfficialJeongseong | None:
        return pick_current(await self.repo.list_starting_since(today - timedelta(days=JEONGSEONG_MAX_DAYS)), today)

    async def current(self) -> OfficialJeongseongCurrentResponse:
        today = self.today_fn()
        official = await self._current(today)
        if official is None:
            return OfficialJeongseongCurrentResponse(official=None)
        count = (await self.repo.participant_counts([official.id])).get(official.id, 0)
        state = official_state(official, today)
        return OfficialJeongseongCurrentResponse(
            official=OfficialJeongseongPublic(
                id=official.id,
                name=official.name,
                intro=official.intro,
                started_on=official.started_on,
                duration_days=official.duration_days,
                end_on=period_end(official.started_on, official.duration_days),
                notice_url=official.notice_url,
                state="upcoming" if state == "upcoming" else "ongoing",
                today_day=official_day(official.started_on, official.duration_days, today),
                participants=count if count >= self.min_count else None,
            )
        )

    # --- 함께하기 (API-HD-133) ------------------------------------------------------

    async def join(self, user_id: uuid.UUID, official_id: uuid.UUID) -> JeongseongOfficialPeriod:
        """지금 공식 정성(진행 중 또는 가장 가까운 예정)에만 함께한다. 이미 함께하고 있으면 그대로 돌려준다(멱등)."""
        today = self.today_fn()
        # 끝난 참여 정리(커밋·롤백 가능)를 먼저 한다 — 뒤에 읽는 official 이 만료되지 않게.
        existing = await self.jeongseong.resolve_official(user_id, today)
        official = await self._current(today)
        if official is None or official.id != official_id:
            if await self.repo.get(official_id) is None:
                raise NotFoundError(detail=NOT_FOUND)
            raise ConflictError(detail="지금 함께할 수 있는 공식 정성이 아니에요")
        if existing is not None:
            if existing.official_id == official.id:
                return await self.jeongseong.to_official_response(existing, today)
            raise ConflictError(detail="이미 함께하는 공식 정성이 있어요")
        period = JeongseongPeriod(
            user_id=user_id,
            topic=official.name,
            duration_days=official.duration_days,
            started_on=official.started_on,
            official_id=official.id,
        )
        try:
            saved = await self.jeongseong.repo.create(period)
        except IntegrityError as exc:
            # 같은 사람이 동시에 두 번 눌렀다 — 먼저 들어간 행을 돌려준다.
            # 저장소가 롤백해 official 이 만료됐으므로 같은 값인 인자 official_id 와 견준다.
            existing = await self.jeongseong.repo.get_active_official(user_id)
            if existing is None or existing.official_id != official_id:
                raise ConflictError(detail="이미 함께하는 공식 정성이 있어요") from exc
            saved = existing
        return await self.jeongseong.to_official_response(saved, today)
