"""SPARSE_TOKENIZER 플래그에 따른 sparse 임베딩 경로."""

import sys
from unittest.mock import MagicMock, patch

import pytest
from fastembed import SparseTextEmbedding

from app.core.config import settings
from app.modules.pipeline import embedder


def _fake_sparse() -> MagicMock:
    sparse = MagicMock()
    sparse.indices.tolist.return_value = [1]
    sparse.values.tolist.return_value = [0.5]
    return sparse


async def test_whitespace_keeps_existing_path(monkeypatch: pytest.MonkeyPatch) -> None:
    """꺼져 있으면 모델 생성 인자·입력 문자열·embed 사용이 지금과 같고, 토크나이저 모듈을 import 하지 않는다."""
    monkeypatch.setattr(settings, "sparse_tokenizer", "whitespace")
    monkeypatch.setattr(embedder, "_sparse_model", None)
    monkeypatch.setitem(sys.modules, "app.modules.pipeline.sparse_tokenizer", None)  # import 하면 ImportError

    with patch.object(embedder, "SparseTextEmbedding") as model_cls:
        model = model_cls.return_value
        model.embed.side_effect = lambda texts: iter([_fake_sparse() for _ in texts])

        assert embedder.embed_sparse("참부모님께서") == ([1], [0.5])
        assert embedder.embed_sparse_batch(["축복결혼을", "주관하셨다"]) == [([1], [0.5])] * 2
        assert await embedder.embed_sparse_async("참부모님께서") == ([1], [0.5])

    model_cls.assert_called_once_with(model_name="Qdrant/bm25")
    assert [call.args[0] for call in model.embed.call_args_list] == [
        ["참부모님께서"],
        ["축복결혼을", "주관하셨다"],
        ["참부모님께서"],
    ]
    model.query_embed.assert_not_called()


@pytest.fixture
def kiwi_model_kwargs(monkeypatch: pytest.MonkeyPatch, tmp_path) -> list[dict]:
    """kiwi 플래그 + 실제 BM25 모델. 생성 인자를 기록해 돌려준다.

    specific_model_path 로 Hugging Face 내려받기를 피한다(stemmer 를 끄면 모델 폴더의 파일을 읽지 않는다).
    """
    created: list[dict] = []

    def make(**kwargs) -> SparseTextEmbedding:
        created.append(kwargs)
        return SparseTextEmbedding(specific_model_path=str(tmp_path), **kwargs)

    monkeypatch.setattr(settings, "sparse_tokenizer", "kiwi")
    monkeypatch.setattr(embedder, "_sparse_model", None)
    monkeypatch.setattr(embedder, "SparseTextEmbedding", make)
    return created


async def test_kiwi_document_uses_embed_and_query_uses_query_embed(kiwi_model_kwargs: list[dict]) -> None:
    document = "참부모님께서는 축복결혼의 의미를 말씀하셨습니다."
    doc_indices, doc_values = embedder.embed_sparse_batch([document])[0]
    query_indices, query_values = await embedder.embed_sparse_async("축복결혼 의미")

    assert kiwi_model_kwargs == [
        {"model_name": "Qdrant/bm25", "disable_stemmer": True, "avg_len": settings.sparse_avg_len}
    ]
    # 문서는 embed(BM25 TF 값), 질문은 query_embed(토큰마다 1.0)
    assert embedder.embed_sparse(document) == (doc_indices, doc_values)
    assert all(value != 1.0 for value in doc_values)
    assert query_values == [1.0] * len(query_indices)
    # 조사가 떨어져 질문 토큰(축복·결혼·의미)이 문서 토큰과 겹친다
    assert len(set(doc_indices) & set(query_indices)) >= 2


@pytest.mark.parametrize("query", ["ㅋㅋ", "?"])
async def test_kiwi_query_without_tokens_returns_empty_sparse(kiwi_model_kwargs: list[dict], query: str) -> None:
    assert await embedder.embed_sparse_async(query) == ([], [])
