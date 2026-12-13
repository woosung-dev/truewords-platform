"""원문 구간 나누기(pagination) — 목차 칸 경계에 맞추고 칸마다 3청크 이하로 고르게 나눈다."""

from dataclasses import dataclass

from app.modules.hoondok.reading.pagination import PAGE_MAX_CHUNKS, build_pages, page_of


@dataclass
class Section:
    position: int
    level: int
    start_chunk_index: int
    end_chunk_index: int


def spans(pages):
    return [(p.start, p.end, p.part, p.parts) for p in pages]


def test_without_sections_splits_every_three_chunks():
    assert spans(build_pages(11)) == [(0, 2, 1, 1), (3, 5, 1, 1), (6, 8, 1, 1), (9, 10, 1, 1)]
    assert build_pages(0) == []


def test_sections_split_evenly_inside_each_leaf():
    # 편(0~29) 안에 장 둘(3~14, 15~29). 편 머리(0~2)는 따로 한 구간이다.
    sections = [Section(1, 1, 0, 29), Section(2, 2, 3, 14), Section(3, 2, 15, 29)]
    pages = build_pages(32, sections)
    assert spans(pages) == [
        (0, 2, 1, 1),
        (3, 5, 1, 4),  # 12청크 → 3·3·3·3
        (6, 8, 2, 4),
        (9, 11, 3, 4),
        (12, 14, 4, 4),
        (15, 17, 1, 5),  # 15청크 → 3·3·3·3·3
        (18, 20, 2, 5),
        (21, 23, 3, 5),
        (24, 26, 4, 5),
        (27, 29, 5, 5),
        (30, 31, 1, 1),  # 목차 밖 꼬리
    ]
    assert all(p.size <= PAGE_MAX_CHUNKS for p in pages)
    # 구간이 권 전체를 빈틈없이 덮는다
    assert [p.start for p in pages[1:]] == [p.end + 1 for p in pages[:-1]]


def test_uneven_leaf_puts_longer_parts_first():
    assert spans(build_pages(7, [Section(1, 2, 0, 6)])) == [(0, 2, 1, 3), (3, 4, 2, 3), (5, 6, 3, 3)]


def test_sections_outside_total_are_clipped():
    assert spans(build_pages(4, [Section(1, 2, 2, 99)])) == [(0, 1, 1, 1), (2, 3, 1, 1)]


def test_page_of_finds_the_page_holding_a_chunk():
    pages = build_pages(32, [Section(1, 1, 0, 29), Section(2, 2, 3, 14), Section(3, 2, 15, 29)])
    assert [page_of(pages, i) for i in (0, 2, 3, 6, 7, 29, 31)] == [1, 1, 2, 3, 3, 10, 11]
    assert page_of(pages, 32) == 0 and page_of(pages, -1) == 0 and page_of([], 0) == 0
