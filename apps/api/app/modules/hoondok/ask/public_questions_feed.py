"""오늘의 추천 질문 편성 — DB 없는 순수 계산(같은 입력·같은 날이면 같은 결과).

- 15자리 묶음을 끝까지 되풀이한다: 요즘 인기 7 → 요즘 관심 4 → 골고루 4.
- 요즘 인기(hot): 최근 14일의 (조회 + 3 × 질문) 을 날마다 반감기 7일로 줄여 더한다. 오래 쌓인 누적만으로 위를 차지하지 않게.
- 요즘 관심(interest): 최근 7일 AI 질문 중 뜻이 비슷한 수(public_questions_interest 가 3일마다 센다). 0 이면 관심 자리에 넣지 않는다.
- 골고루(random): 아직 안 고른 것 중 날짜로 고정한 무작위 — 하루 동안은 같은 순서.
- 자리에 맞는 후보가 없으면 다음 인기로 채운다. 고정 질문은 여기 넣지 않는다 — 읽을 때 맨 앞에 붙인다.
"""

import random
from collections.abc import Iterable
from dataclasses import dataclass
from datetime import date, datetime
from typing import Literal, cast

HALF_LIFE_DAYS = 7
HOT_WINDOW_DAYS = 14
FeedReason = Literal["hot", "interest", "random"]
# 고정 다음 15칸 묶음: 1~7 요즘 인기 · 8~11 요즘 관심 · 12~15 골고루
BLOCK = cast(list[FeedReason], ["hot"] * 7 + ["interest"] * 4 + ["random"] * 4)
BLOCK_SIZE = len(BLOCK)


@dataclass(frozen=True)
class FeedCandidate:
    id: str
    published_at: datetime
    hot: float
    total: int  # 누적 인기도 — 최근 신호가 같을 때 가른다
    interest: int = 0


def hot_score(events: Iterable[tuple[date, int]], today: date) -> float:
    """(KST 날짜, 신호 크기) 목록 → 반감기로 줄인 합. 창 밖·미래 날짜는 버린다."""
    score = 0.0
    for day, weight in events:
        age = (today - day).days
        if 0 <= age < HOT_WINDOW_DAYS:
            score += weight * 0.5 ** (age / HALF_LIFE_DAYS)
    return score


def build_feed(candidates: list[FeedCandidate], today: date) -> list[tuple[str, FeedReason]]:
    """후보 전체의 오늘 순서와 각 자리의 이유."""
    by_hot = sorted(candidates, key=lambda c: (c.hot, c.total, c.published_at, c.id), reverse=True)
    by_interest = sorted(
        (c for c in candidates if c.interest > 0),
        key=lambda c: (c.interest, c.hot, c.total, c.published_at, c.id),
        reverse=True,
    )
    rng = random.Random(today.toordinal())
    chosen: set[str] = set()
    feed: list[tuple[str, FeedReason]] = []

    def take(pool: list[FeedCandidate]) -> FeedCandidate | None:
        return next((c for c in pool if c.id not in chosen), None)

    while len(feed) < len(candidates):
        slot = BLOCK[len(feed) % BLOCK_SIZE]
        pick: FeedCandidate | None = None
        if slot == "interest":
            pick = take(by_interest)
        elif slot == "random":
            rest = [c for c in by_hot if c.id not in chosen]
            pick = rng.choice(rest) if rest else None
        reason: FeedReason = slot if pick is not None else "hot"
        pick = pick or take(by_hot)
        assert pick is not None  # 남은 후보가 있다
        chosen.add(pick.id)
        feed.append((pick.id, reason))
    return feed
