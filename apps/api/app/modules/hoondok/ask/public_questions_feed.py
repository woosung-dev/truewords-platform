"""오늘의 추천 질문 편성 — DB 없는 순수 계산(같은 입력·같은 날이면 같은 결과).

- 최근 인기(hot): 최근 14일의 (조회 + 3 × 질문) 을 날마다 반감기 7일로 줄여 더한다. 오래 쌓인 누적만으로 위를 차지하지 않게.
- 앞 10자리는 인기 7 · 신규 2(공개 7일 이내) · 탐색 1(어제 앞 10개에 없던 것 중 날짜로 고정한 무작위) 순으로 채운다.
  자리에 맞는 후보가 없으면 다음 인기로 채운다. 11번째부터는 인기순이다.
- 고정 질문은 여기 넣지 않는다 — 읽을 때 맨 앞에 붙인다.
"""

import random
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal

HALF_LIFE_DAYS = 7
HOT_WINDOW_DAYS = 14
NEW_DAYS = 7
FeedReason = Literal["hot", "new", "explore"]
# 앞 10자리 구성. 흐름(trend) 자리는 아직 없어 인기로 채운다.
HOT: list[FeedReason] = ["hot"]
SLOT_PATTERN: list[FeedReason] = HOT * 7 + ["new", "new", "explore"]


@dataclass(frozen=True)
class FeedCandidate:
    id: str
    published_at: datetime
    published_on: date  # KST 날짜
    hot: float
    total: int  # 누적 인기도 — 최근 신호가 같을 때 가른다


def hot_score(events: Iterable[tuple[date, int]], today: date) -> float:
    """(KST 날짜, 신호 크기) 목록 → 반감기로 줄인 합. 창 밖·미래 날짜는 버린다."""
    score = 0.0
    for day, weight in events:
        age = (today - day).days
        if 0 <= age < HOT_WINDOW_DAYS:
            score += weight * 0.5 ** (age / HALF_LIFE_DAYS)
    return score


def build_feed(candidates: list[FeedCandidate], today: date, yesterday_head: set[str]) -> list[tuple[str, FeedReason]]:
    """후보 전체의 오늘 순서와 각 자리의 이유."""
    by_hot = sorted(candidates, key=lambda c: (c.hot, c.total, c.published_at, c.id), reverse=True)
    newest = sorted(
        (c for c in candidates if (today - c.published_on).days < NEW_DAYS),
        key=lambda c: (c.published_at, c.id),
        reverse=True,
    )
    rng = random.Random(today.toordinal())
    chosen: set[str] = set()
    feed: list[tuple[str, FeedReason]] = []

    def take(pool: list[FeedCandidate]) -> FeedCandidate | None:
        return next((c for c in pool if c.id not in chosen), None)

    for slot in SLOT_PATTERN:
        pick: FeedCandidate | None = None
        if slot == "new":
            pick = take(newest)
        elif slot == "explore":
            fresh = sorted(c.id for c in candidates if c.id not in chosen and c.id not in yesterday_head)
            if fresh:
                explore_id = rng.choice(fresh)
                pick = next(c for c in candidates if c.id == explore_id)
        reason: FeedReason = slot if pick is not None else "hot"
        pick = pick or take(by_hot)
        if pick is None:
            return feed
        chosen.add(pick.id)
        feed.append((pick.id, reason))
    feed += [(c.id, "hot") for c in by_hot if c.id not in chosen]  # pyright: ignore[reportAssignmentType]
    return feed
