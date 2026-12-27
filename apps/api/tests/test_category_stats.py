"""카테고리 통계가 source·volume facet 두 집계를 맞게 합치는지 확인한다."""

from typing import Any, cast

from app.modules.datasource.qdrant_service import DataSourceQdrantService
from app.modules.qdrant import RawQdrantClient
from app.modules.qdrant.raw_client import FacetHit

_VOLUMES = {"L": ["원리강론"], "M": ["평화경", "천성경"]}


class FakeQdrant:
    async def facet(
        self, collection: str, *, key: str, facet_filter: dict[str, Any] | None = None, limit: int
    ) -> list[FacetHit]:
        if key == "source":
            assert facet_filter is None
            return [FacetHit(value="L", count=3), FacetHit(value="M", count=7)]
        assert key == "volume" and facet_filter is not None
        [condition] = facet_filter["must"]
        assert condition["key"] == "source"
        return [FacetHit(value=v, count=1) for v in _VOLUMES.get(condition["match"]["value"], [])]


async def _stats(keys: set[str]) -> dict[str, tuple[int, list[str], int]]:
    service = DataSourceQdrantService(cast(RawQdrantClient, FakeQdrant()), "c")
    return {s.source: (s.total_chunks, s.volumes, s.volume_count) for s in await service.get_category_stats(keys)}


async def test_category_stats_combines_chunk_counts_and_sorted_volumes() -> None:
    """Qdrant 에 없는 카테고리(X)는 0건으로 나온다."""
    assert await _stats({"L", "M", "X"}) == {
        "L": (3, ["원리강론"], 1),
        "M": (7, ["천성경", "평화경"], 2),
        "X": (0, [], 0),
    }


async def test_category_stats_without_categories_is_empty() -> None:
    assert await _stats(set()) == {}
