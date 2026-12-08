"""오늘의 추천 질문 편성 — 반감기 점수·자리 구성·빈 자리 대체·같은 날 같은 결과."""

from datetime import date, datetime, timedelta, timezone

from app.modules.hoondok.ask.public_questions_feed import FeedCandidate, build_feed, hot_score

TODAY = date(2026, 12, 9)


def cand(qid: str, *, hot: float = 0, age_days: int = 30, total: int = 0) -> FeedCandidate:
    on = TODAY - timedelta(days=age_days)
    return FeedCandidate(
        id=qid,
        published_at=datetime(on.year, on.month, on.day, tzinfo=timezone.utc),
        published_on=on,
        hot=hot,
        total=total,
    )


def test_hot_score_halves_every_seven_days_and_drops_old():
    assert hot_score([(TODAY, 4)], TODAY) == 4
    assert hot_score([(TODAY - timedelta(days=7), 4)], TODAY) == 2
    assert hot_score([(TODAY - timedelta(days=14), 100), (TODAY + timedelta(days=1), 100)], TODAY) == 0


def test_slots_hot_then_new_then_explore():
    old = [cand(f"h{n}", hot=100 - n) for n in range(12)]
    fresh = [cand("n1", age_days=1), cand("n2", age_days=3), cand("n_old", age_days=7)]
    feed = build_feed(old + fresh, TODAY, yesterday_head={f"h{n}" for n in range(12)} | {"n_old"})
    head = feed[:10]
    assert head[:7] == [(f"h{n}", "hot") for n in range(7)]
    assert head[7:9] == [("n1", "new"), ("n2", "new")]  # 공개 7일 이내만, 최근 공개순
    assert head[9] == ("h7", "hot")  # 어제 앞 10개 밖 후보가 없으면 탐색 자리는 다음 인기로
    assert [r for _, r in feed[10:]] == ["hot"] * (len(feed) - 10)
    assert sorted(i for i, _ in feed) == sorted(c.id for c in old + fresh)


def test_empty_slots_fall_back_to_hot_and_small_pool():
    feed = build_feed([cand("a", hot=1), cand("b", hot=2)], TODAY, yesterday_head={"a", "b"})
    assert feed == [("b", "hot"), ("a", "hot")]
    assert build_feed([], TODAY, set()) == []


def test_explore_is_stable_within_a_day_and_skips_yesterday_head():
    pool = [cand(f"q{n:02}", hot=50 - n) for n in range(40)]
    yesterday = {f"q{n:02}" for n in range(10)}
    first = build_feed(pool, TODAY, yesterday)
    assert first == build_feed(list(reversed(pool)), TODAY, yesterday)  # 입력 순서와 무관
    explore = [i for i, r in first if r == "explore"]
    assert len(explore) == 1 and explore[0] not in yesterday
    picks = {next(i for i, r in build_feed(pool, TODAY + timedelta(days=d), yesterday) if r == "explore") for d in range(10)}
    assert len(picks) > 1  # 날이 바뀌면 탐색 질문도 바뀐다


def test_ties_break_by_total_then_recency():
    feed = build_feed([cand("old", total=5), cand("big", total=9), cand("recent", age_days=20)], TODAY, {"old", "big", "recent"})
    assert [i for i, _ in feed] == ["big", "old", "recent"]
