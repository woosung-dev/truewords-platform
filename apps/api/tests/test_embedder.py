from unittest.mock import MagicMock, patch

from app.modules.pipeline.embedder import embed_sparse


def test_embed_sparse_returns_indices_and_values():
    mock_sparse = MagicMock()
    mock_sparse.indices.tolist.return_value = [1, 5, 10]
    mock_sparse.values.tolist.return_value = [0.5, 0.3, 0.8]

    with patch("app.modules.pipeline.embedder.get_sparse_model") as mock_get:
        mock_model = MagicMock()
        mock_model.embed.return_value = iter([mock_sparse])
        mock_get.return_value = mock_model

        indices, values = embed_sparse("텍스트")

    assert indices == [1, 5, 10]
    assert values == [0.5, 0.3, 0.8]
