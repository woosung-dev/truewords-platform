"""낭독에서 건너뛸 글자 범위(voice_skip.ranges)."""

import time

import pytest
import regex

from app.modules.hoondok.voice_skip import ranges
from app.modules.hoondok.voice_skip.corpus import Book

SOURCE = r"\([^()]*\d-\s*\d[^()]*\)"


def _picked(text: str, *patterns: str, **around: str) -> list[str]:
    return [text[start:end] for start, end in ranges.chunk_spans(patterns, text, **around)]


def test_anchors_are_per_paragraph():
    assert _picked("하나님은 부모입니다.\n\n124\n\n참사랑 124", r"^\d{2,3}$") == ["124"]


def test_first_group_only_and_whole_match_when_group_did_not_take_part():
    assert _picked("3. 하나님은", r"^(\d+[.)])\s+(?=[가-힣])") == ["3."]
    assert _picked("가 12 나 [34]", r"\[(\d+)\]|\d+") == ["12", "34"]


def test_overlaps_become_one_and_empty_matches_are_dropped():
    assert _picked("말씀 (천성경 1-2)", SOURCE, r"\(천성경[^)]*\)", r"x*") == ["(천성경 1-2)"]


def test_citation_cut_between_two_chunks_is_found_on_both_sides():
    left, right = "앞 문단\n\n말씀입니다. (140-316, 86.2.14, p.", "89) 다음 말씀\n\n끝"
    assert _picked(left, SOURCE, after=right) == ["(140-316, 86.2.14, p."]
    assert _picked(right, SOURCE, before=left) == ["89)"]
    # 한쪽만으로는 잡히지 않는다
    assert _picked(left, SOURCE) == _picked(right, SOURCE) == []


def test_neighbour_headings_are_not_joined():
    heading = r"^((?:제\d[부장]) .{1,40}) \d{1,3}$"
    assert _picked("제1장 참부모", heading, after="1절 참가정 12") == []


def test_remove_keeps_the_word_whole_and_sentences_apart():
    text = "하나님(神)의 사랑입니다.(1-2)그다음"
    spans = ranges.chunk_spans([r"\([^()]*\)"], text)
    assert ranges.remove(text, spans) == "하나님의 사랑입니다. 그다음"
    assert ranges.remove(text, []) == text


def test_subtract_leaves_only_what_others_do_not_cover():
    assert ranges.subtract([(0, 10), (20, 30)], [(3, 5), (18, 22)]) == [(0, 3), (5, 10), (22, 30)]


def test_bad_and_endless_patterns_raise():
    with pytest.raises(regex.error):
        ranges.compile_pattern("(")
    with pytest.raises(TimeoutError):
        ranges.find(r"(a|aa)+$", "a" * 60 + "b")


def test_example_stops_before_the_next_match():
    # 예문에서 칠하지 않은 글자는 읽는 글자로 보인다 — 같은 항목이 찾은 이웃 글자를 그냥 두지 않는다.
    book = Book.build(
        "시험.pdf", ["'우'는 '집 우(宇)'이고 '주'는 '집 주(宙)'입니다.", "앞 문단\n\n(1-2)\n\n(3-4)\n\n뒤"]
    )
    hits = book.find(r"\([^)]*\)", time.monotonic() + 5)
    first, second, third, fourth = (book.snippet(hits, at) for at in range(4))
    assert (first.before, first.skipped, first.after) == ("'우'는 '집 우", "(宇)", "'이고 '주'는 '집 주…")
    assert (second.before, second.skipped, second.after) == ("…'이고 '주'는 '집 주", "(宙)", "'입니다.")
    assert (third.before, third.skipped, third.after) == ("앞 문단\n", "(1-2)", "")
    assert (fourth.before, fourth.skipped, fourth.after) == ("", "(3-4)", "\n뒤")
