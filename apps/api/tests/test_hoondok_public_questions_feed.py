"""오늘의 추천 질문 편성 — 반감기 점수·15칸 묶음(인기 7·관심 4·골고루 4)·빈 자리 대체·같은 날 같은 결과."""

import asyncio
import uuid
from datetime import UTC, date, datetime, timedelta
from functools import partial

from sqlalchemy.ext.asyncio import create_async_engine
from sqlalchemy.pool import AsyncAdaptedQueuePool
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.modules.hoondok.ask import public_questions_service
from app.modules.hoondok.ask.public_questions_feed import BLOCK, FeedCandidate, build_feed, hot_score
from app.modules.hoondok.ask.public_questions_interest import interest_due, refresh_interest
from app.modules.hoondok.ask.public_questions_repository import PublicQuestionRepository
from app.modules.hoondok.models import PublicQuestion, PublicQuestionAsk, PublicQuestionFeed, PublicQuestionView

TODAY = date(2026, 12, 9)


def cand(qid: str, *, hot: float = 0, age_days: int = 30, total: int = 0, interest: int = 0) -> FeedCandidate:
    on = TODAY - timedelta(days=age_days)
    return FeedCandidate(
        id=qid,
        published_at=datetime(on.year, on.month, on.day, tzinfo=UTC),
        hot=hot,
        total=total,
        interest=interest,
    )


def test_hot_score_halves_every_seven_days_and_drops_old():
    assert hot_score([(TODAY, 4)], TODAY) == 4
    assert hot_score([(TODAY - timedelta(days=7), 4)], TODAY) == 2
    assert hot_score([(TODAY - timedelta(days=14), 100), (TODAY + timedelta(days=1), 100)], TODAY) == 0


def test_block_repeats_hot_interest_random():
    pool = [cand(f"q{n:02}", hot=100 - n, interest=n + 1) for n in range(40)]
    feed = build_feed(pool, TODAY)
    assert [r for _, r in feed[:30]] == BLOCK * 2
    assert feed[:7] == [(f"q{n:02}", "hot") for n in range(7)]
    # 관심 자리는 관심 수가 큰 순(아직 안 고른 것)
    assert [i for i, _ in feed[7:11]] == ["q39", "q38", "q37", "q36"]
    assert sorted(i for i, _ in feed) == sorted(c.id for c in pool)


def test_empty_interest_and_small_pool_fall_back_to_hot():
    pool = [cand(f"h{n:02}", hot=50 - n) for n in range(9)]
    feed = build_feed(pool, TODAY)
    assert [r for _, r in feed] == ["hot"] * 9  # 관심 0 → 관심 자리도 인기, 골고루 자리는 15칸 뒤라 닿지 않음
    assert [i for i, _ in feed] == [c.id for c in pool]
    assert build_feed([], TODAY) == []


def test_random_is_stable_within_a_day_and_changes_by_day():
    pool = [cand(f"q{n:02}", hot=50 - n) for n in range(40)]
    first = build_feed(pool, TODAY)
    assert first == build_feed(list(reversed(pool)), TODAY)  # 입력 순서와 무관
    assert [r for _, r in first[11:15]] == ["random"] * 4
    picks = {tuple(i for i, r in build_feed(pool, TODAY + timedelta(days=d)) if r == "random") for d in range(5)}
    assert len(picks) > 1


def test_ties_break_by_total_then_recency():
    feed = build_feed([cand("old", total=5), cand("big", total=9), cand("recent", age_days=20)], TODAY)
    assert [i for i, _ in feed] == ["big", "old", "recent"]


async def test_parallel_requests_build_the_feed_once_without_holding_connections(tmp_path, monkeypatch):
    """목록은 로그인 없이 열린다. 하루 첫 요청이 몰려도 관심 수는 한 번만 세고, 기다리는 요청은 DB 커넥션을 쥐지 않는다."""
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/q.db", poolclass=AsyncAdaptedQueuePool)
    async with engine.begin() as conn:
        tables = [PublicQuestion, PublicQuestionView, PublicQuestionAsk, PublicQuestionFeed]
        await conn.run_sync(SQLModel.metadata.create_all, tables=[vars(t)["__table__"] for t in tables])
    pool = engine.pool
    assert isinstance(pool, AsyncAdaptedQueuePool)
    async with AsyncSession(engine) as session:
        session.add(
            PublicQuestion(
                id="q1",
                user_id=uuid.uuid4(),
                message_id=uuid.uuid4(),
                question="질문",
                answer_md="답",
                answer_mode="standard",
                sources=[],
                status="published",
            )
        )
        await session.commit()
    embedded: list[str] = []
    held: list[int] = []

    async def embed(text: str) -> list[float]:
        embedded.append(text)
        await asyncio.sleep(0.2)  # 나머지 요청이 모두 편성을 기다릴 때까지
        held.append(pool.checkedout())
        return [0.1]

    async def count(vectors, since_ts):
        return [1]

    monkeypatch.setattr(
        public_questions_service, "refresh_interest", partial(refresh_interest, embed=embed, count_similar=count)
    )

    async def ask() -> list[tuple[str, str]]:
        async with AsyncSession(engine, expire_on_commit=False) as session:
            return await public_questions_service.ordered_public_ids(PublicQuestionRepository(session), TODAY, None)

    results = await asyncio.gather(*(ask() for _ in range(4)))
    await engine.dispose()
    assert [[question_id for question_id, _ in ids] for ids in results] == [["q1"]] * 4
    assert embedded == ["질문"] and held == [0]


class FakeRepo:
    def __init__(self, targets):
        self.targets = targets
        self.saved: dict | None = None

    async def list_interest_targets(self):
        return self.targets

    async def release(self):
        pass

    async def save_interest(self, values, day):
        self.saved = {"values": values, "day": day}


async def test_interest_refresh_embeds_once_and_counts():
    repo = FakeRepo([("a", "질문 A", [0.1], None), ("b", "질문 B", None, None)])
    embedded: list[str] = []

    async def embed(text: str) -> list[float]:
        embedded.append(text)
        return [0.2]

    async def count(vectors, since_ts):
        assert vectors == [[0.1], [0.2]]
        return [3, 0]

    await refresh_interest(repo, TODAY, embed=embed, count_similar=count)  # type: ignore[arg-type]
    assert embedded == ["질문 B"]  # 저장된 임베딩은 다시 만들지 않는다
    assert repo.saved == {"values": {"a": ([0.1], 3), "b": ([0.2], 0)}, "day": TODAY}


async def test_interest_refresh_waits_three_days_and_keeps_old_on_failure():
    assert not interest_due(TODAY - timedelta(days=2), TODAY)
    assert interest_due(TODAY - timedelta(days=3), TODAY)
    assert interest_due(None, TODAY)

    async def boom(*_args):
        raise RuntimeError("qdrant down")

    fresh = FakeRepo([("a", "질문", [0.1], TODAY - timedelta(days=2))])
    await refresh_interest(fresh, TODAY, embed=boom, count_similar=boom)  # type: ignore[arg-type]
    assert fresh.saved is None  # 기한 전이면 부르지도 않는다

    due = FakeRepo([("a", "질문", [0.1], TODAY - timedelta(days=3))])
    await refresh_interest(due, TODAY, embed=boom, count_similar=boom)  # type: ignore[arg-type]
    assert due.saved is None  # 실패하면 이전 점수를 그대로 둔다
