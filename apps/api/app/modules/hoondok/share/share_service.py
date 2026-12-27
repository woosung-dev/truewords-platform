"""훈독 나눔 (API-HD-087~090, DEC-PWA-031).

- 나누기는 선택이다. 오늘(KST) 편성된 네 단계 훈독을 서버 기록(meditate 완료)으로 마친 사용자만 나눌 수 있다.
- 남의 나눔은 오늘 마친 사용자에게만 열린다(마치기 전에는 몇 명이 나눴는지만). 오늘 편성분만 보인다.
- 이름은 본인이 켠 경우에만 보이고 아니면 "익명의 식구". 교회·모임 단위는 없다(DEC-PWA-023 ⑧).
- 본인은 언제든 내릴 수 있다(하드 삭제). 관리자는 숨기거나 다시 보이게 할 수 있고 감사 기록이 남는다.
  관리자가 숨긴 나눔은 본인이 다시 나눠도 숨김을 유지한다.
"""

import uuid
from collections.abc import Callable
from datetime import date, datetime

from app.core.common.clock import today_kst, utcnow
from app.core.errors import ConflictError, NotFoundError
from app.modules.admin.service import AdminService
from app.modules.hoondok.share.share_repository import MeditationShareRepository, Row
from app.modules.hoondok.share.share_schemas import (
    ANONYMOUS,
    MeditationShareAdminItem,
    MeditationShareAdminList,
    MeditationShareFeed,
    MeditationShareInput,
    MeditationShareItem,
    MyMeditationShare,
    ShareStatus,
)
from app.modules.hoondok.share_models import MeditationShare
from app.modules.identity.models import User

PAGE = 20
NOT_TODAY = "오늘 훈독만 나눌 수 있어요"
NOT_DONE = "오늘 네 단계 훈독을 마친 뒤 나눌 수 있어요"
NOT_FOUND = "나눔을 찾을 수 없어요"


def _is_emptied(share: MeditationShare) -> bool:
    """본인이 내린 숨김 나눔 — 본문은 없고 관리자의 숨김만 남아 있다."""
    return not (share.marked or share.find_text or share.act_text)


def _item(share: MeditationShare, name: str, viewer: uuid.UUID | None) -> MeditationShareItem:
    return MeditationShareItem(
        id=share.id,
        author=name if share.show_name else ANONYMOUS,
        is_mine=viewer is not None and share.user_id == viewer,
        created_at=share.created_at,
        marked=list(share.marked),
        find_text=share.find_text,
        act_text=share.act_text,
    )


class MeditationShareService:
    def __init__(self, repo: MeditationShareRepository, today_fn: Callable[[], date] = today_kst) -> None:
        self.repo = repo
        self.today_fn = today_fn

    async def feed(self, user: User | None, before: datetime | None) -> MeditationShareFeed:
        today = self.today_fn()
        content_id = await self.repo.scheduled_content(today)
        if content_id is None:
            return MeditationShareFeed(date=today, content_id=None, is_unlocked=False, count=0, items=[])
        count = await self.repo.count_visible(today, content_id)
        is_unlocked = user is not None and await self.repo.has_meditated(user.id, today)
        if not is_unlocked:
            return MeditationShareFeed(date=today, content_id=content_id, is_unlocked=False, count=count, items=[])
        rows = await self.repo.page_visible(today, content_id, before, PAGE + 1)
        has_more = len(rows) > PAGE
        rows = rows[:PAGE]
        viewer = user.id if user else None
        return MeditationShareFeed(
            date=today,
            content_id=content_id,
            is_unlocked=True,
            count=count,
            items=[_item(s, n, viewer) for s, n in rows],
            next_before=rows[-1][0].created_at if has_more and rows else None,
        )

    async def mine(self, user: User) -> MyMeditationShare:
        today = self.today_fn()
        content_id = await self.repo.scheduled_content(today)
        share = await self.repo.get_mine(user.id, today, content_id) if content_id else None
        if share is None or _is_emptied(share):
            return MyMeditationShare(share=None)
        return MyMeditationShare(
            share=_item(share, user.display_name, user.id),
            show_name=share.show_name,
            is_hidden=share.status == "hidden",
        )

    async def share(self, user: User, data: MeditationShareInput) -> MyMeditationShare:
        today = self.today_fn()
        if await self.repo.scheduled_content(today) != data.content_id:
            raise ConflictError(NOT_TODAY)
        if not await self.repo.has_meditated(user.id, today):
            raise ConflictError(NOT_DONE)
        share = await self.repo.get_mine(user.id, today, data.content_id)
        if share is None:
            share = MeditationShare(user_id=user.id, content_id=data.content_id, open_date=today)
        share.marked = data.marked
        share.find_text = data.find_text
        share.act_text = data.act_text
        share.show_name = data.show_name
        share.updated_at = utcnow()
        await self.repo.save(share)
        return await self.mine(user)

    async def unshare(self, user: User) -> None:
        today = self.today_fn()
        content_id = await self.repo.scheduled_content(today)
        # 관리자가 같은 순간 숨기면 상태를 읽은 뒤 지우는 사이에 숨김이 사라진다 — 행을 잠그고 읽는다.
        share = await self.repo.get_mine(user.id, today, content_id, lock=True) if content_id else None
        if share is None:
            return
        if share.status == "hidden":
            # 행을 지우면 다시 나눌 때 관리자의 숨김이 풀린다. 본문만 비우고 숨김 상태는 남긴다.
            share.marked, share.find_text, share.act_text = [], "", ""
            share.updated_at = utcnow()
            await self.repo.save(share)
            return
        await self.repo.delete(share)

    # --- 관리자 -------------------------------------------------------------

    @staticmethod
    def _admin(row: Row) -> MeditationShareAdminItem:
        share, name = row
        return MeditationShareAdminItem(
            id=share.id,
            open_date=share.open_date,
            display_name=name,
            show_name=share.show_name,
            status="hidden" if share.status == "hidden" else "visible",
            created_at=share.created_at,
            marked=list(share.marked),
            find_text=share.find_text,
            act_text=share.act_text,
        )

    async def admin_list(
        self, day: date | None, status: ShareStatus | None, page: int, page_size: int
    ) -> MeditationShareAdminList:
        rows, total = await self.repo.page_admin(day, status, (page - 1) * page_size, page_size)
        return MeditationShareAdminList(items=[self._admin(r) for r in rows], total=total)

    async def admin_set_status(
        self, share_id: uuid.UUID, status: ShareStatus, audit: AdminService, actor: uuid.UUID
    ) -> MeditationShareAdminItem:
        row = await self.repo.get_locked(share_id)
        if row is None:
            raise NotFoundError(NOT_FOUND)
        share, _ = row
        share.status = status
        share.updated_at = utcnow()
        await self.repo.flush(share)
        # 감사 기록에는 나눔 본문을 싣지 않는다
        await audit.log_audit(
            admin_user_id=actor,
            action=f"meditation_share.{'hide' if status == 'hidden' else 'show'}",
            target_table="hoondok_meditation_shares",
            target_id=share.id,
            changes={"status": status},
        )
        item = self._admin(row)
        if status == "visible" and _is_emptied(share):
            await self.repo.delete(share)  # 본인이 이미 내렸다 — 숨김을 풀면 남길 것이 없다
        return item
