"""원문 청크 범위 읽기. AI 훈독과 AI 요약 외부 가져오기가 같은 규칙으로 원문을 뽑는다."""

import logging

from app.core.config import settings
from app.core.errors import DomainError, InvalidError
from app.modules.qdrant.filters import build_filter, field_match, field_range

logger = logging.getLogger(__name__)

# 장 구간 뒤로 더 읽는 청크 수. 편의 마지막 절은 장 끝 청크 너머까지 이어진다(실측, 15 미만이면 누락).
TAIL_CHUNKS = 15


async def read_chunks(
    source_client, volume: str, lo: int, hi: int, *, label: str, extract_failed: str
) -> list[str]:
    """청크 [lo, hi] 원본을 읽기 순서로. 중간이 비면 이어 붙일 수 없어 실패로 본다.

    label 은 로그에 남길 호출 쪽 이름, extract_failed 는 범위를 잇지 못했을 때 보여 줄 문구다."""
    if source_client is None:
        raise DomainError(status_code=503, detail="원문 저장소에 연결할 수 없어요")
    texts: dict[int, str] = {}
    offset = None
    flt = build_filter(
        must=[field_match("volume", volume), field_range("chunk_index", gte=lo, lte=hi)]
    )
    try:
        while True:
            points, offset = await source_client.scroll(
                settings.collection_name,
                scroll_filter=flt,
                with_payload=["chunk_index", "text"],
                limit=256,
                offset=offset,
            )
            for point in points:
                payload = point.payload or {}
                texts[int(payload["chunk_index"])] = str(payload.get("text") or "")
            if offset is None:
                break
    except Exception:
        logger.exception("%s source scroll failed", label)
        raise DomainError(
            status_code=503, detail="원문을 불러오지 못했어요. 다시 시도해 주세요"
        ) from None
    indices = sorted(texts)
    if not indices or indices != list(range(indices[0], indices[0] + len(indices))):
        raise InvalidError(extract_failed)
    return [texts[i] for i in indices]
