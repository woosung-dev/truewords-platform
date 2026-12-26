"""소스 문자열 대신 적재 실행 결과로 재업로드·부분 적재·정리를 검증한다."""

import asyncio
import unicodedata
from pathlib import Path
from types import SimpleNamespace
from typing import Any, Literal, cast
from unittest.mock import AsyncMock, Mock

import pytest

from app.modules.admin import ingest_service as service
from app.modules.datasource.qdrant_service import DataSourceQdrantService
from app.modules.pipeline import ingestor
from app.modules.pipeline.ingestion_models import IngestionStatus
from app.modules.pipeline.ingestion_repository import IngestionJobRepository
from app.modules.qdrant import RawQdrantClient
from app.modules.qdrant.raw_client import QdrantPoint


@pytest.fixture
def execution(tmp_path, monkeypatch):
    path = tmp_path / "말씀.txt"
    path.write_text("원문")
    repo = AsyncMock(spec=IngestionJobRepository)
    repo.get_by_volume_key.return_value = None
    monkeypatch.setattr(service, "extract_text", Mock(return_value="원문"))
    monkeypatch.setattr(
        service,
        "extract_metadata",
        Mock(return_value={"volume": "v", "title": "제목", "date": ""}),
    )
    monkeypatch.setattr(service, "classify_book_series", Mock(return_value=""))
    monkeypatch.setattr(service, "chunk_recursive", Mock(return_value=[object(), object(), object()]))
    snapshot = AsyncMock(return_value=(["B"], 0))
    monkeypatch.setattr(service, "_get_existing_snapshot", snapshot)
    ingest = Mock(
        return_value={
            "chunk_count": 3,
            "total_chunks": 3,
            "elapsed_sec": 0,
            "is_partial": False,
        }
    )
    monkeypatch.setattr(service, "ingest_chunks", ingest)
    delete = Mock()
    monkeypatch.setattr(ingestor, "sync_delete_by_filter", delete)

    def run(policy="merge"):
        service._run_file_standard(
            path,
            path.name,
            "A",
            policy,
            run_repo=lambda fn: asyncio.run(fn(repo)),
            run_async=asyncio.run,
        )

    return SimpleNamespace(path=path, repo=repo, snapshot=snapshot, ingest=ingest, delete=delete, run=run)


def job(status, *, same_hash=True, processed=3, total=3):
    return SimpleNamespace(
        status=status,
        processed_chunks=processed,
        total_chunks=total,
        content_hash=service._compute_content_hash("원문") if same_hash else "old",
    )


def test_skip_completed_same_content_does_not_delete_or_embed(execution):
    e = execution
    e.repo.get_by_volume_key.return_value = job(IngestionStatus.COMPLETED)
    e.snapshot.return_value = (["B"], 3)
    e.run("skip")
    e.ingest.assert_not_called()
    e.delete.assert_not_called()
    e.repo.complete_job.assert_awaited_once_with("말씀.txt", 3, total_chunks=3)
    assert not e.path.exists()


@pytest.mark.parametrize("policy", ["merge", "replace", "skip"])
def test_completed_changed_content_restarts_from_zero(execution, policy):
    e = execution
    e.repo.get_by_volume_key.return_value = job(IngestionStatus.COMPLETED, same_hash=False)
    e.snapshot.return_value = (["B"], 3)
    e.run(policy)
    e.delete.assert_called_once()
    assert e.ingest.call_args.kwargs["start_chunk"] == 0
    assert e.ingest.call_args.kwargs["payload_sources"] == (None if policy == "replace" else ["A", "B"])
    e.repo.complete_job.assert_awaited_once_with("말씀.txt", 3, total_chunks=3)
    assert not e.path.exists()


def test_partial_continues_and_keeps_progress(execution):
    e = execution
    e.repo.get_by_volume_key.return_value = job(IngestionStatus.PARTIAL, processed=1)
    e.snapshot.return_value = (["B"], 1)
    e.ingest.return_value = {
        "chunk_count": 1,
        "total_chunks": 3,
        "elapsed_sec": 0,
        "is_partial": True,
    }
    e.run()
    e.delete.assert_not_called()
    assert e.ingest.call_args.kwargs["start_chunk"] == 1
    e.repo.mark_partial.assert_awaited_once_with("말씀.txt", 2)
    e.repo.complete_job.assert_not_awaited()
    assert not e.path.exists()


def test_changed_content_after_failed_reupload_replaces_old_chunks(execution):
    """완료된 책을 다시 올리다 실패하면 옛 문단이 남는다. 고친 파일을 이어 붙이지 않고 처음부터 적재한다."""
    e = execution
    e.repo.get_by_volume_key.return_value = job(IngestionStatus.FAILED, same_hash=False, processed=0, total=0)
    e.snapshot.return_value = (["B"], 3)
    e.run()
    e.delete.assert_called_once()
    assert e.ingest.call_args.kwargs["start_chunk"] == 0
    assert e.ingest.call_args.kwargs["payload_sources"] == ["A", "B"]


def test_provider_failure_marks_failed_and_removes_file(execution):
    e = execution
    e.ingest.side_effect = RuntimeError("fixture failure")
    e.run()
    e.repo.fail_job.assert_awaited_once_with("말씀.txt", "fixture failure")
    assert not e.path.exists()


class MemoryQdrant:
    """스냅샷·삭제·적재가 함께 쓰는 메모리 Qdrant. 실제처럼 저장된 바이트와 정확히 같은 값만 맞는다."""

    def __init__(self, volumes: list[str]) -> None:
        self.payloads: dict[Any, dict[str, Any]] = {
            f"old-{i}": {"volume": volume, "source": ["B"]} for i, volume in enumerate(volumes)
        }

    def _match(self, qdrant_filter: dict[str, Any]) -> list[Any]:
        [condition] = qdrant_filter["must"]
        assert condition["key"] == "volume"
        match = condition["match"]
        wanted = match["any"] if "any" in match else [match["value"]]
        return [i for i, payload in self.payloads.items() if payload["volume"] in wanted]

    async def scroll(
        self, _collection: str, *, scroll_filter: dict[str, Any], **_kwargs: Any
    ) -> tuple[list[QdrantPoint], None]:
        return [QdrantPoint(id=i, score=0.0, payload=self.payloads[i]) for i in self._match(scroll_filter)], None

    def delete(self, _collection: str, qdrant_filter: dict[str, Any]) -> None:
        for i in self._match(qdrant_filter):
            del self.payloads[i]

    def upsert(self, _collection: str, points: list[dict[str, Any]]) -> None:
        self.payloads.update({p["id"]: p["payload"] for p in points})


@pytest.mark.parametrize("stored_forms", [["NFC"], ["NFD"], ["NFC", "NFD"]])
def test_completed_reupload_leaves_no_old_chunks_in_either_form(
    tmp_path: Path, monkeypatch: pytest.MonkeyPatch, stored_forms: list[Literal["NFC", "NFD"]]
) -> None:
    """옛 적재가 NFD 로 남긴 청크도 재업로드 때 지운다. point id 가 volume 바이트로 정해져 덮어써지지 않는다."""
    filename = "천성경.txt"
    others = ["평화경.txt", "천성경 (증보판).txt"]
    qdrant = MemoryQdrant([unicodedata.normalize(form, filename) for form in stored_forms] + others)
    repo = AsyncMock(spec=IngestionJobRepository)
    repo.get_by_volume_key.return_value = job(IngestionStatus.COMPLETED, same_hash=False)
    monkeypatch.setattr(
        service,
        "get_qdrant_service",
        AsyncMock(return_value=DataSourceQdrantService(cast(RawQdrantClient, qdrant), "c")),
    )
    monkeypatch.setattr(ingestor, "sync_delete_by_filter", qdrant.delete)
    monkeypatch.setattr(ingestor, "_sync_upsert", qdrant.upsert)
    monkeypatch.setattr(ingestor, "_ensure_payload_indexes", Mock())
    monkeypatch.setattr(ingestor, "embed_dense_batch", lambda texts, **_: [[0.0] for _ in texts])
    monkeypatch.setattr(ingestor, "embed_sparse_batch", lambda texts: [([0], [1.0]) for _ in texts])
    monkeypatch.setattr(ingestor.time, "sleep", Mock())
    # 라우터처럼 원래 이름과 무관한 임시 파일로 넘긴다.
    path = tmp_path / "tmpupload.txt"
    path.write_text("새 원문입니다.")

    service._run_file_standard(
        path,
        filename,
        "A",
        "merge",
        run_repo=lambda fn: asyncio.run(fn(repo)),
        run_async=asyncio.run,
    )

    repo.fail_job.assert_not_awaited()
    assert sorted((p["volume"], p["source"]) for p in qdrant.payloads.values()) == sorted(
        [(filename, ["A", "B"]), *((other, ["B"]) for other in others)]
    )
