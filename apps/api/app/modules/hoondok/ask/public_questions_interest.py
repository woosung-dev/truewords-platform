"""요즘 관심 — 공개 질문마다 최근 7일 AI 질문 중 뜻이 비슷한 수를 센다. 3일에 한 번만 다시 센다.

질문 임베딩은 한 번 만들어 저장하고, 비교 대상은 시맨틱 캐시에 쌓인 최근 질문(캐시 미스만 저장돼 서로 다른 질문)이다.
페이지를 열 때마다 부르지 않는다 — 오늘의 편성을 만들 때 기한이 지났을 때만 돈다.
실패(Gemini·Qdrant)는 경고만 남기고 이전 점수를 그대로 쓴다. 날짜를 남기지 않아 다음 편성 때 다시 시도한다.
"""

import logging
import time
from collections.abc import Awaitable, Callable
from datetime import date

from app.core.common.gemini import embed_dense_query
from app.modules.cache.service import SemanticCacheService
from app.modules.hoondok.ask.public_questions_repository import PublicQuestionRepository

logger = logging.getLogger(__name__)

INTEREST_REFRESH_DAYS = 3
INTEREST_WINDOW_DAYS = 7
# [가정] 같은 뜻으로 볼 유사도 — 캐시 적중 기준(0.88)보다 넓게 잡아 "비슷한 주제"까지 센다.
INTEREST_SIMILARITY = 0.80
INTEREST_LIMIT = 50

Embed = Callable[[str], Awaitable[list[float]]]
CountSimilar = Callable[[list[list[float]], float], Awaitable[list[int]]]


async def _count_with_cache(vectors: list[list[float]], since_ts: float) -> list[int]:
    return await SemanticCacheService().count_recent_similar(vectors, since_ts, INTEREST_SIMILARITY, INTEREST_LIMIT)


def interest_due(last_on: date | None, today: date) -> bool:
    return last_on is None or (today - last_on).days >= INTEREST_REFRESH_DAYS


async def refresh_interest(
    repo: PublicQuestionRepository,
    today: date,
    *,
    embed: Embed = embed_dense_query,
    count_similar: CountSimilar = _count_with_cache,
) -> None:
    """기한이 지났으면 published 질문의 관심 수를 다시 센다(커밋)."""
    targets = await repo.list_interest_targets()
    if not targets or not interest_due(max((t[3] for t in targets if t[3]), default=None), today):
        return
    await repo.release()
    try:
        embeddings = {qid: emb or await embed(question) for qid, question, emb, _ in targets}
        since_ts = time.time() - INTEREST_WINDOW_DAYS * 86400
        counts = await count_similar(list(embeddings.values()), since_ts)
    except Exception as exc:
        logger.warning("public_question.interest_refresh_failed", extra={"error": repr(exc)})
        return
    await repo.save_interest({qid: (emb, n) for (qid, emb), n in zip(embeddings.items(), counts, strict=True)}, today)
