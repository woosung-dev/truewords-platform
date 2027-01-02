"""관리자 오늘 운영 요약 (API-HD-073) — 송출 판정·7일 띠·처리 대기·오늘 지표가 사용자 화면 규칙과 맞는지."""

import uuid
from datetime import UTC, date, datetime, timedelta

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import StaticPool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.config import settings
from app.main import app
from app.modules.admin.dependencies import get_current_admin
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.dependencies import get_hoondok_stats_service
from app.modules.hoondok.models import (
    AskUsage,
    ContentRight,
    JeongseongPeriod,
    MissionLog,
    NotificationPreference,
    PublicQuestion,
    PushSubscription,
    WordCard,
)
from app.modules.hoondok.stats.stats_repository import HoondokStatsRepository
from app.modules.hoondok.stats.stats_service import HoondokStatsService
from app.modules.hoondok.summary_models import SummaryUnit
from app.modules.identity.models import User
from app.modules.pipeline.ingestion_models import IngestionJob, IngestionStatus

TODAY = date(2026, 12, 3)
YESTERDAY = TODAY - timedelta(days=1)
BASE = datetime(2026, 11, 1, tzinfo=UTC)
URL = "/admin/hoondok/stats/today"

TABLE_NAMES = [
    "users",
    "hoondok_ai_daily_contents",
    "hoondok_ai_daily_schedule",
    "content_rights",
    "word_cards",
    "push_subscriptions",
    "notification_preferences",
    "hoondok_public_questions",
    "ai_summary_revisions",
    "ai_summary_units",
    "ingestion_jobs",
    "mission_logs",
    "jeongseong_periods",
    "hoondok_ask_usage",
    "hoondok_rule_cutovers",
]


@pytest.fixture
async def ctx():
    engine = create_async_engine("sqlite+aiosqlite://", poolclass=StaticPool, connect_args={"check_same_thread": False})
    async with engine.begin() as conn:
        await conn.run_sync(SQLModel.metadata.create_all, tables=[SQLModel.metadata.tables[n] for n in TABLE_NAMES])
    session = AsyncSession(engine, expire_on_commit=False)
    app.dependency_overrides[get_hoondok_stats_service] = lambda: HoondokStatsService(
        HoondokStatsRepository(session), today_fn=lambda: TODAY
    )
    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4(), "email": settings.demo_admin_email}
    client = TestClient(app)
    client.session = session  # type: ignore[attr-defined]
    try:
        yield client
    finally:
        app.dependency_overrides.pop(get_hoondok_stats_service, None)
        app.dependency_overrides.pop(get_current_admin, None)
        await session.close()
        await engine.dispose()


async def add(client, *rows) -> None:
    session: AsyncSession = client.session
    session.add_all(rows)
    await session.commit()


def user(n: int, *, deleted: bool = False) -> User:
    return User(
        id=uuid.UUID(int=n),
        email=f"u{n}@example.com",
        display_name=f"u{n}",
        deleted_at=BASE if deleted else None,
    )


def ai_daily(day: date | None, *, status: str = "ready", title: str = "오늘의 말씀") -> list[object]:
    """콘텐츠 1건 — day 를 주면 그날 편성표 행도 함께 만든다."""
    row = AiDailyContent(
        id=uuid.uuid4(),
        volume="천성경.pdf",
        toc_slug="p1-c1-s1",
        location_label="제1편 1장 1절",
        paragraph_from=1,
        paragraph_to=3,
        source_paragraphs=["말씀"],
        status=status,
        model="test",
        draft={"title": title} if status == "ready" else None,
    )
    return [row] if day is None else [row, AiDailySchedule(day=day, content_id=row.id)]


def right(status: str = "allowed", full_text: bool = True) -> ContentRight:
    return ContentRight(volume="천성경.pdf", status=status, scope_full_text=full_text, work_title="천성경")


def card(n: int, *, status: str = "active", pinned_on: date | None = None) -> WordCard:
    return WordCard(
        id=uuid.UUID(int=n),
        text=f"말씀 {n}",
        volume="천성경.pdf",
        chunk_id=f"c{n}",
        chunk_index=n,
        work_title="천성경",
        source_label="천성경",
        status=status,
        pinned_on=pinned_on,
        created_at=BASE + timedelta(minutes=n),
    )


async def test_empty_db_reports_missing_and_zeroes(ctx):
    res = ctx.get(URL)
    assert res.status_code == 200
    body = res.json()
    assert body["date"] == TODAY.isoformat()
    assert body["checks"]["ai_daily"] == {"status": "missing", "title": None, "location_label": None}
    assert body["checks"]["card"] == {"status": "none", "active_count": 0}
    assert body["checks"]["push"] == {"sent_today": 0, "failing": 0, "enabled_users": 0}
    assert [d["date"] for d in body["week"]] == [(TODAY + timedelta(days=i)).isoformat() for i in range(7)]
    assert all(d == {"date": d["date"], "ai_daily": "empty", "card": "none"} for d in body["week"])
    assert body["queue"].pop("ai_daily_empty_days") == 7  # 편성이 하나도 없으면 7일 모두 빈 날
    assert set(body["queue"].values()) == {0}
    assert body["today"]["jeongseong"] == {"total": 0, "by_duration": {"7": 0, "21": 0, "40": 0}}


async def test_published_with_right_and_week_strip(ctx):
    await add(
        ctx,
        right(),
        *ai_daily(TODAY),
        *ai_daily(TODAY + timedelta(days=2)),
        *ai_daily(None),  # 보관함에만 있는 글은 띠에 안 잡힌다
        *ai_daily(TODAY - timedelta(days=1)),  # 띠 밖
        card(1),
        card(2, pinned_on=TODAY + timedelta(days=1)),
        card(3, status="draft", pinned_on=TODAY),  # draft 고정은 무시
    )
    body = ctx.get(URL).json()
    assert body["checks"]["ai_daily"] == {
        "status": "published",
        "title": "오늘의 말씀",
        "location_label": "제1편 1장 1절",
    }
    assert body["checks"]["card"] == {"status": "rotation", "active_count": 2}
    assert [d["ai_daily"] for d in body["week"]] == ["ready", "empty", "ready", "empty", "empty", "empty", "empty"]
    assert [d["card"] for d in body["week"]][:3] == ["rotation", "pinned", "rotation"]


@pytest.mark.parametrize("r", [None, right(status="pending"), right(full_text=False)])
async def test_published_without_right_is_hidden(ctx, r):
    rows: list[object] = [*ai_daily(TODAY)]
    if r is not None:
        rows.append(r)
    await add(ctx, *rows)
    check = ctx.get(URL).json()["checks"]["ai_daily"]
    # 사용자 화면은 이 글을 숨긴다 — 관리자에게는 경고로 알린다
    assert check["status"] == "no_right"
    assert check["title"] == "오늘의 말씀"


async def test_ready_but_unscheduled_is_missing(ctx):
    await add(ctx, right(), *ai_daily(None))
    assert ctx.get(URL).json()["checks"]["ai_daily"]["status"] == "missing"


async def test_queue_counts(ctx):
    cr = right(status="pending")
    await add(
        ctx,
        user(1),
        cr,
        right_other := ContentRight(volume="말씀선집 1권", status="pending", work_title="말씀선집"),
        *ai_daily(None, status="failed"),
        *ai_daily(None, status="failed"),
        *ai_daily(None),  # 준비됨·편성 안 됨 — 대기로 세지 않는다
        *ai_daily(None, status="generating"),
        *ai_daily(TODAY),  # 오늘만 편성 → 7일 중 빈 날 6
        PublicQuestion(
            id="q1",
            user_id=uuid.UUID(int=1),
            message_id=uuid.uuid4(),
            question="?",
            answer_md="!",
            answer_mode="standard",
            status="pending",
        ),
        PublicQuestion(
            id="q2",
            user_id=uuid.UUID(int=1),
            message_id=uuid.uuid4(),
            question="?",
            answer_md="!",
            answer_mode="standard",
            status="published",
        ),
        IngestionJob(filename="a.pdf", volume_key="a", status=IngestionStatus.FAILED),
        IngestionJob(filename="a.pdf", volume_key="a2", status=IngestionStatus.FAILED),  # 같은 파일은 1건
        IngestionJob(filename="b.pdf", volume_key="b", status=IngestionStatus.COMPLETED),
    )
    await add(
        ctx,
        SummaryUnit(content_right_id=cr.id, slug="s1", review_status="draft", draft={}),
        SummaryUnit(content_right_id=cr.id, slug="s2", review_status="review", draft={}),
        SummaryUnit(content_right_id=right_other.id, slug="s3", review_status="published", draft={}),
    )
    assert ctx.get(URL).json()["queue"] == {
        "ai_daily_failed": 2,
        "ai_daily_empty_days": 6,
        "questions_pending": 1,
        "summaries_in_review": 2,
        "rights_pending": 2,
        "ingest_failed": 1,
    }


async def test_today_metrics_exclude_deleted_users(ctx):
    await add(ctx, user(1), user(2), user(3, deleted=True), user(4))
    await add(
        ctx,
        MissionLog(user_id=uuid.UUID(int=1), mission_date=TODAY, kind="read"),
        MissionLog(user_id=uuid.UUID(int=2), mission_date=TODAY, kind="read"),
        MissionLog(user_id=uuid.UUID(int=3), mission_date=TODAY, kind="read"),  # 삭제 사용자
        MissionLog(user_id=uuid.UUID(int=1), mission_date=TODAY, kind="pray"),  # 다른 미션
        MissionLog(user_id=uuid.UUID(int=1), mission_date=YESTERDAY, kind="read"),
        AskUsage(user_id=uuid.UUID(int=1), day=TODAY, used=3),
        AskUsage(user_id=uuid.UUID(int=2), day=TODAY, used=2),
        AskUsage(user_id=uuid.UUID(int=3), day=TODAY, used=9),
        AskUsage(user_id=uuid.UUID(int=1), day=YESTERDAY, used=4),
        JeongseongPeriod(user_id=uuid.UUID(int=1), topic="t", duration_days=21, started_on=TODAY),
        JeongseongPeriod(user_id=uuid.UUID(int=2), topic="t", duration_days=7, started_on=TODAY, status="completed"),
        JeongseongPeriod(user_id=uuid.UUID(int=3), topic="t", duration_days=40, started_on=TODAY),
        JeongseongPeriod(user_id=uuid.UUID(int=4), topic="t", duration_days=100, started_on=TODAY),  # 직접 정한 기간
        NotificationPreference(user_id=uuid.UUID(int=1), read_enabled=True),
        NotificationPreference(user_id=uuid.UUID(int=2), read_enabled=False),
        NotificationPreference(user_id=uuid.UUID(int=3), read_enabled=True),
        PushSubscription(user_id=uuid.UUID(int=1), endpoint="e1", p256dh="k", auth="a", last_sent_on=TODAY),
        PushSubscription(
            user_id=uuid.UUID(int=1), endpoint="e2", p256dh="k", auth="a", last_sent_on=YESTERDAY, failed_count=2
        ),
    )
    body = ctx.get(URL).json()
    assert body["today"] == {
        "read_users": {"today": 2, "yesterday": 1},
        "ai_questions": {"today": 5, "yesterday": 4},
        "jeongseong": {"total": 2, "by_duration": {"7": 0, "21": 1, "40": 0, "100": 1}},
    }
    assert body["checks"]["push"] == {"sent_today": 1, "failing": 1, "enabled_users": 1}
    # 응답에는 개수만 — 사용자 식별자가 새지 않는다
    assert str(uuid.UUID(int=1)) not in str(body)


async def test_read_users_count_any_star_kind_once_per_user(ctx):
    """훈독 완료 = 사용자 별 기준(STAR_KINDS). 네 단계 훈독·말씀 읽기만 한 사람도 세고, 여러 개 해도 1명, 기도만은 세지 않는다."""
    await add(ctx, user(1), user(2), user(3), user(4))
    await add(
        ctx,
        MissionLog(user_id=uuid.UUID(int=1), mission_date=TODAY, kind="read"),
        MissionLog(user_id=uuid.UUID(int=1), mission_date=TODAY, kind="meditate"),  # 같은 사람 → 1명
        MissionLog(user_id=uuid.UUID(int=2), mission_date=TODAY, kind="meditate"),  # 네 단계 훈독만
        MissionLog(user_id=uuid.UUID(int=3), mission_date=TODAY, kind="study"),  # 말씀 읽기만
        MissionLog(user_id=uuid.UUID(int=4), mission_date=TODAY, kind="pray"),  # 기도는 별이 아니다
        MissionLog(user_id=uuid.UUID(int=4), mission_date=YESTERDAY, kind="study"),
    )
    body = ctx.get(URL).json()
    assert body["today"]["read_users"] == {"today": 3, "yesterday": 1}
