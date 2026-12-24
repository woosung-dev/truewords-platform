"""한국어 sparse 토크나이저가 로컬 실험 기준 구현과 같은 토큰을 내는지 확인한다(순서 무관, 집합 기준)."""

import pytest

from app.modules.pipeline.sparse_tokenizer import tokenize, tokenize_batch

# (원문, 기대 토큰) — 조사·어미 제거, 사전 용어와 함께 남길 낱말, 낱말 중간 줄바꿈, 용언 어간+"다"
_CASES = [
    ("참부모님께서 축복결혼을 주관하셨다", {"참부모", "축복", "결혼", "주관", "부모"}),
    ("하늘부모님의 심정", {"하늘부모", "심정", "부모"}),
    ("훈독회를 합니다", {"훈독회", "훈독"}),
    ("초\n월해서 사랑\n하는 사람", {"초월", "사랑", "사람"}),
    ("교회장로님이 오셨다", {"교회", "장로", "오시다"}),
    ("조건물을 세워", {"조건물", "세우다"}),
    # 불규칙 용언(듣다·돕다·아름답다)은 Kiwi 가 VV-I / VA-I 로 표시한다
    (
        "말씀을 듣고 이웃을 도와야 아름다운 길을 걸어갈 수 있다",
        {"말씀", "듣다", "이웃", "돕다", "아름답다", "길", "걸어가다"},
    ),
]


@pytest.mark.parametrize(("text", "expected"), _CASES)
def test_tokenize_matches_reference(text: str, expected: set[str]) -> None:
    assert set(tokenize(text)) == expected


def test_tokenize_batch_equals_single() -> None:
    texts = [text for text, _ in _CASES]
    assert tokenize_batch(texts) == [tokenize(text) for text in texts]


@pytest.mark.parametrize("text", ["ㅋㅋ", "?", ""])
def test_text_without_content_words_gives_no_tokens(text: str) -> None:
    assert tokenize(text) == []
