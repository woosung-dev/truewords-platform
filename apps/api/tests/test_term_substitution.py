"""답변 용어 치환 엔진 — 조사 맞춤과 스트리밍 조각 경계."""

import itertools

import pytest

from app.modules.safety.term_substitution import TermRule, TermSubstituter, apply_term_rules

RULES = [TermRule("아멘", "아주"), TermRule("하나님", "하늘 부모님")]


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("아멘은 기도의 끝입니다.", "아주는 기도의 끝입니다."),
        ("아멘이 울렸다.", "아주가 울렸다."),
        ("아멘을 외쳤다.", "아주를 외쳤다."),
        ("아멘과 함께", "아주와 함께"),
        ("아멘으로 마친다", "아주로 마친다"),
        ("아멘이여!", "아주여!"),
        # 서술격 조사는 조사로 보지 않는다
        ("이것은 아멘이다.", "이것은 아주이다."),
        # 받침이 같으면 조사를 그대로 둔다
        ("하나님은 사랑이시다.", "하늘 부모님은 사랑이시다."),
        # 따옴표 속 인용도 바꾼다
        ("“하나님의 뜻”이라고 하셨다.", "“하늘 부모님의 뜻”이라고 하셨다."),
    ],
)
def test_apply_fixes_josa(text: str, expected: str) -> None:
    assert apply_term_rules(text, RULES) == expected


def test_rieul_batchim_takes_ro() -> None:
    assert apply_term_rules("아주로 간다", [TermRule("아주", "하늘")]) == "하늘로 간다"
    assert apply_term_rules("하늘로 간다", [TermRule("하늘", "아멘")]) == "아멘으로 간다"


def test_longer_term_wins_and_no_chaining() -> None:
    rules = [TermRule("하나", "둘"), TermRule("하나님", "하늘 부모님"), TermRule("하늘", "땅")]
    assert apply_term_rules("하나님과 하나", rules) == "하늘 부모님과 둘"


def test_no_rules_is_identity() -> None:
    assert apply_term_rules("아멘", []) == "아멘"


TEXT = "아멘이여, 하나님은 아멘을 들으신다. 끝에 아멘"


@pytest.mark.parametrize("cuts", list(itertools.combinations(range(1, len(TEXT)), 2)))
def test_stream_matches_whole_text(cuts: tuple[int, int]) -> None:
    a, b = cuts
    chunks = [TEXT[:a], TEXT[a:b], TEXT[b:]]
    sub = TermSubstituter(RULES)
    streamed = "".join(sub.feed(c) for c in chunks) + sub.flush()
    assert streamed == apply_term_rules(TEXT, RULES)


def test_stream_char_by_char() -> None:
    sub = TermSubstituter(RULES)
    streamed = "".join(sub.feed(c) for c in TEXT) + sub.flush()
    assert streamed == apply_term_rules(TEXT, RULES)
