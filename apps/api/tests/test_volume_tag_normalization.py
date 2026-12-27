"""volume 태그·삭제·집계가 NFC·NFD 로 섞여 적재된 한글 volume 을 모두 다루는지 확인한다."""

import unicodedata
from typing import Any, Literal, cast

import pytest

from app.modules.datasource.qdrant_service import DataSourceQdrantService
from app.modules.qdrant import RawQdrantClient
from app.modules.qdrant.raw_client import QdrantPoint

_COLLECTION = "c"


def _nfc(text: str) -> str:
    return unicodedata.normalize("NFC", text)


def _nfd(text: str) -> str:
    return unicodedata.normalize("NFD", text)


class FakeQdrant:
    """volume 조건만 아는 메모리 Qdrant. 실제처럼 저장된 바이트와 정확히 같은 값만 맞는다."""

    def __init__(self, *rows: tuple[str, Any]) -> None:
        # point id 는 1부터 넣은 순서대로 붙는다.
        self.payloads: dict[int, dict[str, Any]] = {
            i: {"volume": volume, "source": source} for i, (volume, source) in enumerate(rows, start=1)
        }
        self.scroll_count = 0
        self.writes: list[tuple[list[str], list[int]]] = []
        self.delete_count = 0

    def _match(self, qdrant_filter: dict[str, Any]) -> list[int]:
        [condition] = qdrant_filter["must"]
        assert condition["key"] == "volume"
        match = condition["match"]
        wanted = match["any"] if "any" in match else [match["value"]]
        return [i for i, payload in self.payloads.items() if payload["volume"] in wanted]

    async def scroll(
        self,
        collection: str,
        *,
        scroll_filter: dict[str, Any],
        with_payload: list[str],
        with_vectors: bool,
        limit: int,
        offset: int | None,
    ) -> tuple[list[QdrantPoint], int | None]:
        assert collection == _COLLECTION
        self.scroll_count += offset is None
        # 페이지를 2개씩 끊어 이어 읽기까지 확인한다.
        start = offset or 0
        ids = self._match(scroll_filter)
        points = [
            QdrantPoint(id=i, score=0.0, payload={k: self.payloads[i][k] for k in with_payload})
            for i in ids[start : start + 2]
        ]
        return points, start + 2 if start + 2 < len(ids) else None

    async def set_payload(self, collection: str, *, payload: dict[str, Any], points: list[int]) -> None:
        assert collection == _COLLECTION
        self.writes.append((payload["source"], points))
        for i in points:
            self.payloads[i].update(payload)

    async def delete(self, collection: str, *, points_selector: dict[str, Any]) -> None:
        assert collection == _COLLECTION
        self.delete_count += 1
        for i in self._match(points_selector):
            del self.payloads[i]

    @property
    def sources(self) -> dict[int, Any]:
        return {i: payload["source"] for i, payload in self.payloads.items()}


def _service(client: FakeQdrant) -> DataSourceQdrantService:
    return DataSourceQdrantService(cast(RawQdrantClient, client), _COLLECTION)


@pytest.mark.asyncio
@pytest.mark.parametrize("form", ["NFC", "NFD"])
async def test_add_volume_tag_finds_volume_in_either_form(form: Literal["NFC", "NFD"]) -> None:
    client = FakeQdrant((unicodedata.normalize(form, "천성경"), ["A"]))

    # 관리자 화면은 NFC 를 보낸다.
    result = await _service(client).add_volume_tag(_nfc("천성경"), "B")

    assert result.updated_chunks == 1
    assert result.updated_sources == ["A", "B"]


@pytest.mark.asyncio
async def test_get_volume_snapshot_counts_both_forms() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["B", "A"]),
        (_nfd("천성경"), "C"),
        (_nfc("천성경"), ""),
        (_nfd("천성경"), []),
        (_nfc("평화경"), ["D"]),
    )

    assert await _service(client).get_volume_snapshot(_nfd("천성경")) == (["A", "B", "C"], 4)


@pytest.mark.asyncio
async def test_get_volume_snapshot_of_missing_volume_is_empty() -> None:
    assert await _service(FakeQdrant()).get_volume_snapshot("vol.txt") == ([], 0)


@pytest.mark.asyncio
async def test_delete_volumes_removes_both_forms_and_only_matched() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["A"]),
        (_nfd("천성경"), ["A"]),
        (_nfd("평화경"), ["A"]),
        (_nfc("원리강론"), ["A"]),
    )

    result = await _service(client).delete_volumes([_nfc("천성경"), _nfd("평화경"), "없는책"])

    assert client.sources == {4: ["A"]}
    assert result.deleted_volumes == sorted([_nfc("천성경"), _nfd("평화경")])
    assert result.total_chunks_deleted == 3
    assert result.skipped == [{"volume": "없는책", "reason": "Qdrant에 해당 volume 없음"}]


@pytest.mark.asyncio
@pytest.mark.parametrize("volumes", [[], ["없는책"]])
async def test_delete_volumes_does_not_delete_when_nothing_matches(volumes: list[str]) -> None:
    client = FakeQdrant((_nfc("천성경"), ["A"]))

    result = await _service(client).delete_volumes(volumes)

    assert client.delete_count == 0
    assert result.deleted_volumes == []
    assert [s["volume"] for s in result.skipped] == volumes


@pytest.mark.asyncio
async def test_add_volume_tag_keeps_other_tags_per_chunk() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["C", "A"]),
        (_nfd("천성경"), "D"),
        (_nfc("천성경"), ["A", "C"]),
        (_nfc("천성경"), ["B"]),
        (_nfc("천성경"), []),
        # 빈 태그는 목록 안에 있으면 그대로 남는다.
        (_nfc("천성경"), ["", "A"]),
        (_nfc("평화경"), ["A"]),
    )

    result = await _service(client).add_volume_tag(_nfc("천성경"), "B")

    assert client.sources == {
        1: ["A", "B", "C"],
        2: ["B", "D"],
        3: ["A", "B", "C"],
        4: ["B"],
        5: ["B"],
        6: ["", "A", "B"],
        7: ["A"],
    }
    # 같은 source 조합은 한 번에 쓴다.
    assert (["A", "B", "C"], [1, 3]) in client.writes
    assert result.volume == _nfc("천성경")
    assert result.updated_sources == ["", "A", "B", "C", "D"]
    assert result.updated_chunks == 5


@pytest.mark.asyncio
@pytest.mark.parametrize("volume", ["vol.txt", "없는책"])
async def test_add_volume_tag_without_change_returns_requested_source(volume: str) -> None:
    client = FakeQdrant(("vol.txt", ["A", "B"]))

    result = await _service(client).add_volume_tag(volume, "B")

    assert client.writes == []
    assert result.updated_sources == ["B"]
    assert result.updated_chunks == 0


@pytest.mark.asyncio
async def test_remove_volume_tag_covers_both_forms() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["B", "A"]),
        (_nfd("천성경"), "B"),
        (_nfc("천성경"), ["C"]),
        (_nfd("천성경"), ["", "B"]),
        (_nfc("평화경"), ["B"]),
    )

    result = await _service(client).remove_volume_tag(_nfd("천성경"), "B")

    assert client.sources == {1: ["A"], 2: [], 3: ["C"], 4: [""], 5: ["B"]}
    assert result.volume == _nfd("천성경")
    # 손대지 않은 청크의 태그(C)는 결과에 넣지 않는다.
    assert result.updated_sources == ["", "A"]
    assert result.updated_chunks == 3


@pytest.mark.asyncio
@pytest.mark.parametrize("volume", ["vol.txt", "없는책"])
async def test_remove_volume_tag_without_change_returns_empty(volume: str) -> None:
    client = FakeQdrant(("vol.txt", ["A"]))

    result = await _service(client).remove_volume_tag(volume, "B")

    assert client.writes == []
    assert result.updated_sources == []
    assert result.updated_chunks == 0


@pytest.mark.asyncio
async def test_add_volume_tags_bulk_reports_updated_and_skipped() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["A"]),
        (_nfd("천성경"), ["", "C"]),
        (_nfd("평화경"), "A"),
        (_nfc("평화경"), ["B"]),
        (_nfc("원리강론"), ["B", "A"]),
        (_nfc("자서전"), ["A"]),
    )
    volumes = [_nfc("천성경"), _nfd("평화경"), _nfc("원리강론"), "없는책"]

    result = await _service(client).add_volume_tags_bulk(volumes, "B")

    assert client.scroll_count == 1
    assert client.sources == {
        1: ["A", "B"],
        2: ["", "B", "C"],
        3: ["A", "B"],
        4: ["B"],
        5: ["B", "A"],
        6: ["A"],
    }
    # 응답에는 요청에 온 표기를 그대로 돌려준다.
    assert result.updated_volumes == sorted([_nfc("천성경"), _nfd("평화경")])
    assert result.skipped_volumes == [
        {"volume": _nfc("원리강론"), "reason": "이미 태그가 있음"},
        {"volume": "없는책", "reason": "Qdrant에 해당 volume 없음"},
    ]
    assert result.total_chunks_modified == 3


@pytest.mark.asyncio
async def test_remove_volume_tags_bulk_reports_updated_and_skipped() -> None:
    client = FakeQdrant(
        (_nfc("천성경"), ["B", "A"]),
        (_nfd("천성경"), "B"),
        (_nfd("평화경"), ["A", "B"]),
        (_nfc("평화경"), ["", "B"]),
        (_nfc("원리강론"), ["A"]),
        (_nfc("자서전"), ["B"]),
    )
    volumes = [_nfc("천성경"), _nfd("평화경"), _nfc("원리강론"), "없는책"]

    result = await _service(client).remove_volume_tags_bulk(volumes, "B")

    assert client.scroll_count == 1
    assert client.sources == {1: ["A"], 2: [], 3: ["A"], 4: [""], 5: ["A"], 6: ["B"]}
    assert result.updated_volumes == sorted([_nfc("천성경"), _nfd("평화경")])
    assert result.skipped_volumes == [
        {"volume": _nfc("원리강론"), "reason": "이미 태그가 없음"},
        {"volume": "없는책", "reason": "Qdrant에 해당 volume 없음"},
    ]
    assert result.total_chunks_modified == 4
