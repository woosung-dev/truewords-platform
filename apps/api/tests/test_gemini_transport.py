"""실제 SDK 전송 계층을 지나는 계약 — 로컬 서버로만 부른다(외부 호출·비용 없음)."""

import asyncio
from contextlib import asynccontextmanager

import pytest
from google import genai
from google.genai import errors, types

from app.core.common import gemini_client

_OK = '{"candidates":[{"content":{"role":"model","parts":[{"text":"답"}]}}]}'


@asynccontextmanager
async def fake_gemini(*replies: tuple[int, str]):
    """요청마다 차례로 (상태, 본문)을 돌려준다. 받은 요청 경로를 함께 준다. 마지막 응답은 되풀이한다."""
    paths: list[str] = []

    async def handle(reader: asyncio.StreamReader, writer: asyncio.StreamWriter) -> None:
        head = (await reader.readuntil(b"\r\n\r\n")).decode()
        length = next((int(h.split(":")[1]) for h in head.split("\r\n") if h.lower().startswith("content-length")), 0)
        await reader.readexactly(length)
        status, body = replies[min(len(paths), len(replies) - 1)]
        paths.append(head.split(" ")[1])
        raw = body.encode()
        writer.write(
            f"HTTP/1.1 {status} X\r\nContent-Type: application/json\r\nContent-Length: {len(raw)}\r\nConnection: close\r\n\r\n".encode()
            + raw
        )
        await writer.drain()
        writer.close()

    server = await asyncio.start_server(handle, "127.0.0.1", 0)
    async with server:
        yield f"http://127.0.0.1:{server.sockets[0].getsockname()[1]}", paths


def _client(options: types.HttpOptions, url: str) -> genai.Client:
    options.base_url = url
    assert options.retry_options is not None
    options.retry_options.initial_delay = 0.01
    options.retry_options.max_delay = 0.02
    return genai.Client(api_key="synthetic-key", http_options=options)


def _error(status: int) -> tuple[int, str]:
    return status, f'{{"error":{{"code":{status},"message":"synthetic","status":"X"}}}}'


async def test_chat_client_retries_429_on_v1beta() -> None:
    async with fake_gemini(_error(429), (200, _OK)) as (url, paths):
        client = _client(gemini_client._build_chat_http_options(), url)
        response = await client.aio.models.generate_content(model="m", contents="질문")
    assert response.text == "답"
    assert paths == ["/v1beta/models/m:generateContent"] * 2


@pytest.mark.parametrize(("status", "calls"), [(400, 1), (429, 1), (503, 3)])
async def test_ingest_client_error_reaches_caller_with_code(status: int, calls: int) -> None:
    """적재용은 429 를 스스로 재시도하지 않는다. 오류 문구에 키가 섞이지 않는다."""
    async with fake_gemini(_error(status)) as (url, paths):
        client = _client(gemini_client._build_restricted_http_options(), url)
        with pytest.raises(errors.APIError) as caught:
            await client.aio.models.generate_content(model="m", contents="질문")
    assert caught.value.code == status
    assert len(paths) == calls
    assert "synthetic-key" not in str(caught.value)
