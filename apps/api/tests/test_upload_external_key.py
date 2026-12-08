"""관리자 외부 Gemini 키 업로드: 키 확인 응답과 적재 경로 전달을 확인한다."""

from __future__ import annotations

import asyncio
from unittest.mock import AsyncMock, Mock, patch

import pytest
from fastapi import HTTPException
from google.genai import errors as genai_errors
from pydantic import SecretStr

from app.modules.admin import data_router
from app.modules.pipeline import ingestor
from app.modules.pipeline.chunker import Chunk

_KEY = "AIza-test-external-key"


def _check(key: str | None, verify: AsyncMock):
    with (
        patch.object(data_router, "build_ingest_client", return_value=Mock(name="client")) as build,
        patch.object(data_router, "verify_embed_client", verify),
    ):
        result = asyncio.run(data_router._external_embed_client(SecretStr(key) if key is not None else None))
    return result, build


def test_no_key_uses_server_default():
    verify = AsyncMock()
    result, build = _check(None, verify)
    assert result is None
    build.assert_not_called()
    verify.assert_not_awaited()


def test_valid_key_returns_client_built_from_that_key():
    verify = AsyncMock()
    result, build = _check(f"  {_KEY}  ", verify)
    build.assert_called_once_with(_KEY)
    assert result is build.return_value
    verify.assert_awaited_once_with(build.return_value)


@pytest.mark.parametrize(
    ("error", "status"),
    [
        (genai_errors.ClientError(429, {"error": {"message": f"quota {_KEY}"}}), 429),
        (genai_errors.ClientError(400, {"error": {"message": f"bad key {_KEY}"}}), 422),
        (genai_errors.ServerError(503, {"error": {"message": "down"}}), 502),
    ],
)
def test_rejected_key_maps_status_without_leaking_key(error, status):
    with pytest.raises(HTTPException) as exc:
        _check(_KEY, AsyncMock(side_effect=error))
    assert exc.value.status_code == status
    assert _KEY not in str(exc.value.detail)


def test_blank_key_is_rejected():
    with pytest.raises(HTTPException) as exc:
        _check("   ", AsyncMock())
    assert exc.value.status_code == 422


def test_ingest_chunks_embeds_with_given_client():
    client = Mock(name="external")
    with (
        patch.object(ingestor, "_sync_upsert"),
        patch.object(ingestor, "embed_dense_batch", return_value=[[0.1] * 1536]) as dense,
        patch.object(ingestor, "embed_sparse_batch", return_value=[{"indices": [1], "values": [0.5]}]),
    ):
        ingestor.ingest_chunks("c", [Chunk(text="말씀", volume="v", chunk_index=0)], client=client)
    assert dense.call_args.kwargs["client"] is client
