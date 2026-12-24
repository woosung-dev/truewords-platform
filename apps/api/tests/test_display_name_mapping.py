# 데이터 소스 display_name 인라인 편집 + chat 응답 lookup 회귀 잠금 테스트.
"""display_name 매핑 경로 단위/회귀 테스트.

전체 통합(DB+Qdrant+Gemini)은 mock 비용이 커서 본 테스트는 다음 축으로 한정:
1. 스키마 잠금 — IngestionJobInfo / UpdateDisplayNameRequest 의 필드 시그니처
2. Repository / Service 시그니처 잠금
3. ChatService._build_display_name_lookup 동작 — ingestion_repo None / 정상 / 예외
"""

from __future__ import annotations

import inspect
import json
import unicodedata
import uuid
from unittest.mock import AsyncMock, MagicMock, patch

import pytest
from pydantic import ValidationError

from app.modules.cache.schemas import CacheHit
from app.modules.chat.pipeline.context import ChatContext
from app.modules.chat.schemas import ChatRequest, Source
from app.modules.chat.service import DEFAULT_RUNTIME_CONFIG, ChatService
from app.modules.datasource.schemas import IngestionJobInfo, UpdateDisplayNameRequest
from app.modules.pipeline.ingestion_repository import IngestionJobRepository
from app.modules.pipeline.ingestion_service import IngestionJobService
from app.modules.search.hybrid import SearchResult

# --- 스키마 ---


def test_ingestion_job_info_required_fields():
    """admin /jobs 응답 schema — display_name 만 nullable."""
    info = IngestionJobInfo(
        volume_key="말씀선집_167권.txt",
        filename="말씀선집_167권.txt",
        source="A",
        display_name=None,
        status="completed",
        total_chunks=120,
    )
    assert info.display_name is None
    assert info.status == "completed"


def test_update_display_name_request_validates_volume_key():
    """volume_key 가 빈 문자열이면 ValidationError."""
    with pytest.raises(ValidationError):
        UpdateDisplayNameRequest(volume_key="", display_name="ok")
    # display_name 은 None 허용
    req = UpdateDisplayNameRequest(volume_key="vk", display_name=None)
    assert req.display_name is None


def test_chat_source_has_display_name_field():
    """chat 응답의 Source 에 display_name 이 들어가는지 잠금."""
    src = Source(volume="167", text="t", score=0.5, source="A", display_name="말씀선집 167권")
    assert src.display_name == "말씀선집 167권"
    # default None
    src2 = Source(volume="1", text="t", score=0.0, source="")
    assert src2.display_name is None


# --- Repository / Service 시그니처 ---


def test_repository_has_update_display_name():
    assert hasattr(IngestionJobRepository, "update_display_name")
    sig = inspect.signature(IngestionJobRepository.update_display_name)
    assert "volume_key" in sig.parameters
    assert "display_name" in sig.parameters


def test_service_has_update_display_name_and_list_jobs():
    assert hasattr(IngestionJobService, "update_display_name")
    assert hasattr(IngestionJobService, "list_jobs")


# --- ChatService lookup 빌드 ---


def _make_chat_service_with_repo(repo) -> ChatService:
    """단순 lookup helper 만 검증 — 다른 stage 는 사용 안 함."""
    chat_repo = MagicMock()
    chatbot_service = MagicMock()
    return ChatService(
        chat_repo=chat_repo,
        chatbot_service=chatbot_service,
        cache_service=None,
        ingestion_repo=repo,
    )


@pytest.mark.asyncio
async def test_build_display_name_lookup_returns_empty_when_no_repo():
    """ingestion_repo 가 None 이면 빈 dict — chat UI 가 fallback 처리."""
    service = _make_chat_service_with_repo(None)
    result = await service._build_display_name_lookup()
    assert result == {}


@pytest.mark.asyncio
async def test_build_display_name_lookup_returns_empty_on_exception():
    """repo 조회 예외도 silent — chat 본 흐름이 막히면 안 된다."""
    repo = MagicMock()
    repo.list_display_names = AsyncMock(side_effect=RuntimeError("DB down"))
    service = _make_chat_service_with_repo(repo)
    result = await service._build_display_name_lookup()
    assert result == {}


@pytest.mark.asyncio
async def test_build_display_name_lookup_is_keyed_by_file_name():
    """문단의 volume(파일 이름 원문)만으로 찾는다. 작업 기록의 source 는 비어 있거나 문단 태그와 다를 수 있다."""
    repo = MagicMock()
    repo.list_display_names = AsyncMock(
        return_value=[
            ("", "말씀선집   056권.pdf", unicodedata.normalize("NFD", "말씀선집 56권")),
            ("", "참어머님 말씀정선집_5권.pdf", "말씀정선집 5권"),
            ("", "말씀선집 005권.pdf", "말씀선집 5권"),
        ]
    )

    lookup = await _make_chat_service_with_repo(repo)._build_display_name_lookup()

    assert lookup == {
        "말씀선집   056권.pdf": "말씀선집 56권",
        "참어머님 말씀정선집_5권.pdf": "말씀정선집 5권",
        "말씀선집 005권.pdf": "말씀선집 5권",
    }


@pytest.mark.parametrize("cached", [True, False])
@pytest.mark.parametrize("stream", [True, False])
async def test_answer_sources_carry_display_name(cached: bool, stream: bool) -> None:
    """말씀선집은 문단 태그가 O 인데 작업 기록의 source 는 비어 있다. 네 응답 경로 모두 표시명을 붙인다."""
    volume = "말씀선집   056권.pdf"
    repo = MagicMock()
    repo.list_display_names = AsyncMock(return_value=[("", volume, "말씀선집 56권")])
    service = _make_chat_service_with_repo(repo)
    service.chat_repo = AsyncMock()
    message = MagicMock(id=uuid.uuid4())
    ctx = ChatContext(request=ChatRequest(query="질문"), session=MagicMock(id=uuid.uuid4()), assistant_message=message)
    ctx.runtime_config = DEFAULT_RUNTIME_CONFIG
    ctx.results = [SearchResult(text="본문", volume=volume, chunk_index=0, score=0.5, source="O", chunk_id="c")]
    if cached:
        source = {"volume": volume, "text": "본문", "score": 0.5, "source": "O", "chunk_id": "c"}
        ctx.cache_hit = True
        ctx.cache_response = CacheHit(question="질문", answer="답", sources=[source], score=1.0, created_at=1.0)

    async def answer_chunks(*_args, **_kwargs):
        yield "답"

    async def generate(ctx: ChatContext) -> ChatContext:
        ctx.answer = "답"
        return ctx

    passthrough = AsyncMock(side_effect=lambda ctx: ctx)
    with (
        patch.object(service, "_run_pre_pipeline", AsyncMock(return_value=ctx)),
        patch.object(service, "_persist_assistant_message_only", AsyncMock(return_value=message)),
        patch.object(service, "_finish_answer", AsyncMock(return_value=None)),
        patch.object(service.runtime_config_stage, "execute", passthrough),
        patch.object(service.intent_classifier_stage, "execute", passthrough),
        patch.object(service.query_rewrite_stage, "execute", passthrough),
        patch.object(service.search_stage, "execute", passthrough),
        patch.object(service.rerank_stage, "execute", passthrough),
        patch.object(service.generation_stage, "execute", AsyncMock(side_effect=generate)),
        patch("app.modules.chat.service.pick_malssum_for_answer", AsyncMock(return_value=None)),
        patch("app.modules.chat.service.generate_answer_stream", answer_chunks),
    ):
        if stream:
            events = [e async for e in service.process_chat_stream(ctx.request)]
            [payload] = [e for e in events if e.startswith("event: sources")]
            names = [s["display_name"] for s in json.loads(payload.split("data: ", 1)[1])["sources"]]
        else:
            names = [s.display_name for s in (await service.process_chat(ctx.request)).sources]

    assert names == ["말씀선집 56권"]
