"""공개 질문 Repository — AsyncSession 은 여기만 보유한다 (DEC-PWA-025).

공개 목록 순서는 서비스가 정한다(고정 → 오늘의 편성). 여기서는 후보·신호·편성 행을 읽고 쓴다.

원본 질문·답은 chat 도메인 테이블(session_messages·answer_citations)에서 읽기만 한다.
"""

import hashlib
import hmac
import uuid
from datetime import date, datetime, timedelta
from typing import Literal

from sqlalchemy import delete, func, update
from sqlalchemy.dialects.postgresql import insert as pg_insert
from sqlalchemy.dialects.sqlite import insert as sqlite_insert
from sqlalchemy.exc import IntegrityError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlmodel import col, select

from app.core.common.clock import utcnow
from app.core.config import settings
from app.modules.chat.models import AnswerCitation, MessageRole, ResearchSession, SessionMessage
from app.modules.hoondok.models import (
    PublicQuestion,
    PublicQuestionAsk,
    PublicQuestionBookmark,
    PublicQuestionFeed,
    PublicQuestionSettings,
    PublicQuestionView,
)

# 인기도 = 조회 수 + 가중치 × 질문 수. 질문(새로 물어 답을 받음)이 조회보다 강한 관심 신호라 3배로 센다.
POPULARITY_ASK_WEIGHT = 3
# 조회 행 보관일 — 오늘의 편성이 최근 14일 조회를 읽는다. 오늘 - 15일보다 오래된 행은 새 행을 넣을 때 지운다.
VIEW_RETENTION_DAYS = 15
# 편성 행 보관일 — 어제 편성(탐색 자리 판단)만 읽지만 확인용으로 일주일 둔다.
FEED_RETENTION_DAYS = 7

AdminSort = Literal["oldest", "newest", "popular"]


def popularity_score():
    """SQL 인기도 식(view_count + 3 * ask_count)."""
    return PublicQuestion.view_count + POPULARITY_ASK_WEIGHT * PublicQuestion.ask_count


def viewer_key(kind: Literal["u", "ip"], value: uuid.UUID | str) -> str:
    """조회자 키 — 사용자(u)·익명 IP(ip) 의 HMAC-SHA256 hex. 서버 비밀로 서명해 원본 id·IP 는 저장하지 않고 역산도 어렵다."""
    secret = settings.admin_jwt_secret.get_secret_value().encode()
    return hmac.new(secret, f"{kind}:{value}".encode(), hashlib.sha256).hexdigest()


def _escape_like(q: str) -> str:
    return q.replace("\\", "\\\\").replace("%", "\\%").replace("_", "\\_")


class PublicQuestionRepository:
    def __init__(self, session: AsyncSession) -> None:
        self.session = session

    # --- 원본(chat) 읽기 -----------------------------------------------------------

    async def get_message(self, message_id: uuid.UUID) -> SessionMessage | None:
        return await self.session.get(SessionMessage, message_id)

    async def get_session_owner(self, session_id: uuid.UUID) -> uuid.UUID | None:
        """채팅 세션의 소유자(user_id). 익명 세션·없는 세션은 None."""
        result = await self.session.execute(select(ResearchSession.user_id).where(ResearchSession.id == session_id))
        return result.scalar_one_or_none()

    async def get_question_before(self, answer: SessionMessage) -> SessionMessage | None:
        """같은 세션에서 답 직전(같은 시각 포함)의 마지막 사용자 질문."""
        result = await self.session.execute(
            select(SessionMessage)
            .where(
                SessionMessage.session_id == answer.session_id,
                SessionMessage.role == MessageRole.USER,
                SessionMessage.created_at <= answer.created_at,
            )
            .order_by(SessionMessage.created_at.desc())
            .limit(1)
        )
        return result.scalars().first()

    async def has_answer_before(self, answer: SessionMessage) -> bool:
        """같은 세션에 이 답보다 먼저 온 답이 있는가 — 있으면 이어 물은 답이다."""
        result = await self.session.execute(
            select(SessionMessage.id)
            .where(
                SessionMessage.session_id == answer.session_id,
                SessionMessage.role == MessageRole.ASSISTANT,
                SessionMessage.created_at < answer.created_at,
            )
            .limit(1)
        )
        return result.first() is not None

    async def list_citations(self, message_id: uuid.UUID, limit: int) -> list[AnswerCitation]:
        result = await self.session.execute(
            select(AnswerCitation)
            .where(AnswerCitation.message_id == message_id)
            .order_by(AnswerCitation.rank_position)
            .limit(limit)
        )
        return list(result.scalars().all())

    # --- 공개 질문 ---------------------------------------------------------------

    async def get(self, question_id: str) -> PublicQuestion | None:
        return await self.session.get(PublicQuestion, question_id)

    async def get_by_message(self, message_id: uuid.UUID) -> PublicQuestion | None:
        result = await self.session.execute(select(PublicQuestion).where(PublicQuestion.message_id == message_id))
        return result.scalar_one_or_none()

    async def list_for_user(self, user_id: uuid.UUID) -> list[PublicQuestion]:
        result = await self.session.execute(
            select(PublicQuestion)
            .where(PublicQuestion.user_id == user_id)
            .order_by(PublicQuestion.created_at.desc(), PublicQuestion.id)
        )
        return list(result.scalars().all())

    async def list_published_keys(self, q: str | None) -> list[tuple[str, int | None, datetime]]:
        """published 의 (id, pin_order, 공개 시각) — 순서는 서비스가 정한다. 본문은 읽지 않는다."""
        query = select(
            PublicQuestion.id,
            PublicQuestion.pin_order,
            func.coalesce(PublicQuestion.reviewed_at, PublicQuestion.created_at),
        ).where(PublicQuestion.status == "published")
        if q:
            query = query.where(PublicQuestion.question.ilike(f"%{_escape_like(q)}%", escape="\\"))
        result = await self.session.execute(query)
        return [(row[0], row[1], row[2]) for row in result.all()]

    async def list_feed_candidates(self) -> list[tuple[str, datetime, int, int]]:
        """편성 후보 — 고정되지 않은 published 의 (id, 공개 시각, 누적 인기도, 요즘 관심)."""
        result = await self.session.execute(
            select(
                PublicQuestion.id,
                func.coalesce(PublicQuestion.reviewed_at, PublicQuestion.created_at),
                popularity_score(),
                PublicQuestion.interest,
            ).where(PublicQuestion.status == "published", PublicQuestion.pin_order.is_(None))  # type: ignore[union-attr]
        )
        return [(row[0], row[1], int(row[2]), int(row[3])) for row in result.all()]

    async def release(self) -> None:
        """읽기만 한 트랜잭션을 끝내 커넥션을 풀에 돌려준다 — 편성 차례·Gemini·Qdrant 를 기다리는 동안 쥐고 있지 않게."""
        await self.session.commit()

    async def list_interest_targets(self) -> list[tuple[str, str, list[float] | None, date | None]]:
        """요즘 관심을 셀 published 의 (id, 질문, 저장된 임베딩, 마지막으로 센 날)."""
        result = await self.session.execute(
            select(
                PublicQuestion.id,
                PublicQuestion.question,
                col(PublicQuestion.embedding),
                col(PublicQuestion.interest_on),
            ).where(PublicQuestion.status == "published")
        )
        return [(row[0], row[1], row[2], row[3]) for row in result.all()]

    async def save_interest(self, values: dict[str, tuple[list[float], int]], day: date) -> None:
        """질문별 (임베딩, 관심 수) 와 센 날을 저장한다. 커밋한다."""
        for question_id, (embedding, interest) in values.items():
            await self.session.execute(
                update(PublicQuestion)
                .where(PublicQuestion.id == question_id)  # type: ignore[arg-type]
                .values(embedding=embedding, interest=interest, interest_on=day)
                .execution_options(synchronize_session=False)
            )
        await self.session.commit()

    async def get_last_interest_on(self) -> date | None:
        result = await self.session.execute(
            select(func.max(PublicQuestion.interest_on)).where(PublicQuestion.status == "published")
        )
        return result.scalar_one_or_none()

    # --- 설정 -------------------------------------------------------------------------

    async def get_feed_size(self, default: int) -> int:
        row = await self.session.get(PublicQuestionSettings, 1)
        return row.feed_size if row else default

    async def set_feed_size(self, size: int) -> None:
        """추천 표시 수를 저장한다. 커밋하지 않는다(감사 기록과 같은 커밋)."""
        row = await self.session.get(PublicQuestionSettings, 1)
        if row is None:
            self.session.add(PublicQuestionSettings(id=1, feed_size=size))
        else:
            row.feed_size = size
            row.updated_at = utcnow()
            self.session.add(row)
        await self.session.flush()

    async def daily_views_since(self, since: date) -> list[tuple[str, date, int]]:
        """(질문, KST 날짜, 그날 조회자 수) — since 이후."""
        result = await self.session.execute(
            select(PublicQuestionView.question_id, PublicQuestionView.day, func.count())
            .where(PublicQuestionView.day >= since)
            .group_by(PublicQuestionView.question_id, PublicQuestionView.day)
        )
        return [(row[0], row[1], int(row[2])) for row in result.all()]

    async def asks_since(self, since: datetime) -> list[tuple[str, datetime]]:
        """(질문, 물은 시각) — since 이후."""
        result = await self.session.execute(
            select(PublicQuestionAsk.question_id, PublicQuestionAsk.created_at).where(
                PublicQuestionAsk.created_at >= since
            )
        )
        return [(row[0], row[1]) for row in result.all()]

    async def get_many(self, ids: list[str]) -> dict[str, PublicQuestion]:
        if not ids:
            return {}
        result = await self.session.execute(select(PublicQuestion).where(PublicQuestion.id.in_(ids)))  # type: ignore[attr-defined]
        return {row.id: row for row in result.scalars().all()}

    # --- 오늘의 편성 ---------------------------------------------------------------

    async def get_feed(self, day: date) -> PublicQuestionFeed | None:
        result = await self.session.execute(
            select(PublicQuestionFeed).where(PublicQuestionFeed.day == day).execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def insert_feed(self, day: date, items: list[dict[str, str]]) -> PublicQuestionFeed:
        """그날 편성을 넣는다. 동시 요청이 먼저 넣었으면 그것을 그대로 쓴다. 오래된 편성은 지운다. 커밋한다."""
        await self.session.execute(
            self._insert()(PublicQuestionFeed).values(day=day, items=items, built_at=utcnow()).on_conflict_do_nothing()
        )
        await self.session.execute(
            delete(PublicQuestionFeed)
            .where(PublicQuestionFeed.day < day - timedelta(days=FEED_RETENTION_DAYS))
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()
        feed = await self.get_feed(day)
        assert feed is not None  # 방금 넣었거나 먼저 들어간 행
        return feed

    async def delete_feed(self, day: date) -> None:
        """그날 편성을 지워 다음 요청이 다시 만들게 한다. 커밋하지 않는다."""
        await self.session.execute(
            delete(PublicQuestionFeed).where(PublicQuestionFeed.day == day).execution_options(synchronize_session=False)
        )

    async def page(
        self, status: str | None, q: str | None, sort: AdminSort, offset: int, limit: int
    ) -> tuple[list[PublicQuestion], int]:
        """admin 목록 — 기본은 신청 오래된 순(검수 대기열). 전체 건수를 함께 돌려준다."""
        query = select(PublicQuestion)
        count = select(func.count()).select_from(PublicQuestion)
        if status is not None:
            query = query.where(PublicQuestion.status == status)
            count = count.where(PublicQuestion.status == status)
        if q:
            clause = PublicQuestion.question.ilike(f"%{_escape_like(q)}%", escape="\\")
            query = query.where(clause)
            count = count.where(clause)
        total = int((await self.session.execute(count)).scalar_one())
        if sort == "newest":
            order = (PublicQuestion.created_at.desc(), PublicQuestion.id)
        elif sort == "popular":
            order = (popularity_score().desc(), PublicQuestion.created_at.desc(), PublicQuestion.id)
        else:
            order = (PublicQuestion.created_at, PublicQuestion.id)
        result = await self.session.execute(query.order_by(*order).offset(offset).limit(limit))
        return list(result.scalars().all()), total

    async def list_pins(self, *, lock: bool = False) -> list[PublicQuestion]:
        """고정된 질문 — pin_order 순. lock 이면 행을 잠가(SELECT ... FOR UPDATE, sqlite 에서는 무시) 동시 고정 변경을 직렬화한다."""
        query = (
            select(PublicQuestion)
            .where(PublicQuestion.pin_order.is_not(None))  # type: ignore[union-attr]
            .order_by(PublicQuestion.pin_order, PublicQuestion.id)  # type: ignore[arg-type]
        )
        if lock:
            query = query.with_for_update()
        result = await self.session.execute(query)
        return list(result.scalars().all())

    async def get_for_update(self, question_id: str) -> PublicQuestion | None:
        """대상 행을 잠그고 읽는다(고정 변경 경로). 캐시된 객체도 DB 값으로 갱신한다."""
        result = await self.session.execute(
            select(PublicQuestion)
            .where(PublicQuestion.id == question_id)
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        return result.scalar_one_or_none()

    async def renumber_pins(self) -> None:
        """남은 고정을 0..n-1 로 이어 붙인다. 커밋하지 않는다."""
        for index, pin in enumerate(await self.list_pins(lock=True)):
            if pin.pin_order != index:
                pin.pin_order = index
                self.session.add(pin)
        await self.session.flush()

    async def save(self, question: PublicQuestion, *, commit: bool = True) -> PublicQuestion:
        """커밋 실패(IntegrityError 포함)는 롤백 뒤 그대로 올린다 — 서비스가 409 로 바꾼다."""
        self.session.add(question)
        try:
            if commit:
                await self.session.commit()
            else:
                await self.session.flush()
        except Exception:
            await self.session.rollback()
            raise
        await self.session.refresh(question)
        return question

    # --- 인기도 -------------------------------------------------------------------

    def _insert(self):
        return pg_insert if self.session.get_bind().dialect.name == "postgresql" else sqlite_insert

    async def record_view(self, question_id: str, key: str, today: date) -> bool:
        """(질문, 조회자, 오늘) 첫 조회면 행을 넣고 view_count 를 원자적으로 올린다. 이미 셌으면 False. 커밋한다.

        동시 요청이 같은 행을 넣으면 한쪽만 rowcount 1 이라 한 번만 센다(unique PK + ON CONFLICT DO NOTHING).
        """
        try:
            result = await self.session.execute(
                self._insert()(PublicQuestionView)
                .values(question_id=question_id, viewer_key=key, day=today)
                .on_conflict_do_nothing()
            )
            if result.rowcount != 1:  # type: ignore[attr-defined]
                await self.session.rollback()
                return False
            await self.session.execute(
                update(PublicQuestion)
                .where(PublicQuestion.id == question_id)
                .values(view_count=PublicQuestion.view_count + 1)
                .execution_options(synchronize_session=False)
            )
            await self.session.execute(
                delete(PublicQuestionView)
                .where(PublicQuestionView.day < today - timedelta(days=VIEW_RETENTION_DAYS))
                .execution_options(synchronize_session=False)
            )
            await self.session.commit()
            return True
        except IntegrityError:
            await self.session.rollback()
            return False

    async def record_ask(self, question_id: str, user_id: uuid.UUID) -> bool:
        """계정당 질문 1회만 ask_count 를 올린다. 이미 셌거나 공개 질문이 아니면 False. 커밋한다."""
        try:
            published = await self.session.execute(
                select(PublicQuestion.id).where(PublicQuestion.id == question_id, PublicQuestion.status == "published")
            )
            if published.first() is None:
                return False
            result = await self.session.execute(
                self._insert()(PublicQuestionAsk)
                .values(question_id=question_id, user_id=user_id, created_at=utcnow())
                .on_conflict_do_nothing()
            )
            if result.rowcount != 1:  # type: ignore[attr-defined]
                await self.session.rollback()
                return False
            await self.session.execute(
                update(PublicQuestion)
                .where(PublicQuestion.id == question_id)
                .values(ask_count=PublicQuestion.ask_count + 1)
                .execution_options(synchronize_session=False)
            )
            await self.session.commit()
            return True
        except IntegrityError:
            await self.session.rollback()
            return False

    # --- 저장 ---------------------------------------------------------------------

    async def add_bookmark(self, question_id: str, user_id: uuid.UUID) -> None:
        """멱등 — 이미 있으면 그대로 둔다. 커밋한다."""
        try:
            await self.session.execute(
                self._insert()(PublicQuestionBookmark)
                .values(question_id=question_id, user_id=user_id, created_at=utcnow())
                .on_conflict_do_nothing()
            )
            await self.session.commit()
        except IntegrityError:
            await self.session.rollback()

    async def remove_bookmark(self, question_id: str, user_id: uuid.UUID) -> None:
        """멱등 — 없어도 오류가 아니다. 커밋한다."""
        await self.session.execute(
            delete(PublicQuestionBookmark)
            .where(PublicQuestionBookmark.question_id == question_id, PublicQuestionBookmark.user_id == user_id)
            .execution_options(synchronize_session=False)
        )
        await self.session.commit()

    async def bookmarked_ids(self, user_id: uuid.UUID, question_ids: list[str]) -> set[str]:
        """주어진 질문 중 내가 담은 것 — 한 번의 쿼리."""
        if not question_ids:
            return set()
        result = await self.session.execute(
            select(PublicQuestionBookmark.question_id).where(
                PublicQuestionBookmark.user_id == user_id, PublicQuestionBookmark.question_id.in_(question_ids)
            )
        )
        return set(result.scalars().all())

    async def list_bookmarked(self, user_id: uuid.UUID, limit: int) -> list[PublicQuestion]:
        """내가 담은 공개(published) 질문 — 최근에 담은 순."""
        result = await self.session.execute(
            select(PublicQuestion)
            .join(PublicQuestionBookmark, PublicQuestionBookmark.question_id == PublicQuestion.id)
            .where(PublicQuestionBookmark.user_id == user_id, PublicQuestion.status == "published")
            .order_by(PublicQuestionBookmark.created_at.desc(), PublicQuestion.id.desc())
            .limit(limit)
        )
        return list(result.scalars().all())

    async def _delete_children(self, question_ids) -> None:
        """조회·질문 중복 방지 행을 먼저 지운다(DB cascade 에 기대지 않는다). 커밋하지 않는다."""
        for model in (PublicQuestionView, PublicQuestionAsk, PublicQuestionBookmark):
            await self.session.execute(
                delete(model).where(model.question_id.in_(question_ids)).execution_options(synchronize_session=False)
            )

    async def delete(self, question: PublicQuestion) -> None:
        await self._delete_children([question.id])
        was_pinned = question.pin_order is not None
        await self.session.delete(question)
        await self.session.flush()
        if was_pinned:
            await self.renumber_pins()  # 고정 순서에 구멍이 남지 않게
        await self.session.commit()

    async def delete_for_user(self, user_id: uuid.UUID) -> None:
        """UserDataPurger 규약 — 커밋하지 않는다. 사용자 저장 커밋에 함께 묶인다.

        내 공개 질문의 자식 행, 내가 다른 질문에 남긴 질문 행(ask)·조회 행(viewer_key=해시)도 함께 지운다.
        남의 질문에 이미 올라간 view_count·ask_count 는 익명 집계라 되돌리지 않는다.
        """
        mine = select(PublicQuestion.id).where(PublicQuestion.user_id == user_id)
        had_pins = (
            await self.session.execute(
                select(PublicQuestion.id).where(
                    PublicQuestion.user_id == user_id, col(PublicQuestion.pin_order).is_not(None)
                )
            )
        ).first() is not None
        await self._delete_children(mine)
        await self.session.execute(
            delete(PublicQuestionAsk)
            .where(col(PublicQuestionAsk.user_id) == user_id)
            .execution_options(synchronize_session=False)
        )
        await self.session.execute(
            delete(PublicQuestionBookmark)
            .where(PublicQuestionBookmark.user_id == user_id)
            .execution_options(synchronize_session=False)
        )
        await self.session.execute(
            delete(PublicQuestionView)
            .where(PublicQuestionView.viewer_key == viewer_key("u", user_id))
            .execution_options(synchronize_session=False)
        )
        await self.session.execute(delete(PublicQuestion).where(PublicQuestion.user_id == user_id))
        if had_pins:
            await self.renumber_pins()
