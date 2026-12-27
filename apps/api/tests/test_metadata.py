"""메타데이터 추출 + 책 시리즈 분류 테스트."""

from pathlib import Path

from app.modules.pipeline.metadata import (
    classify_book_series,
    extract_metadata,
    parse_commemorative_2020,
)


def test_extract_volume_from_filename():
    """파일명에서 권번호 추출."""
    meta = extract_metadata(Path("말씀선집/001권.pdf"), "본문")
    assert meta["volume"] == "001"


def test_extract_volume_from_filename_pattern2():
    """다양한 파일명 패턴에서 권번호 추출."""
    meta = extract_metadata(Path("말씀선집/말씀선집 123권.txt"), "본문")
    assert meta["volume"] == "123"


def test_extract_title_from_filename():
    """파일명에서 제목 추출."""
    meta = extract_metadata(
        Path("원리강론/원리강론 전편 - 제1장 창조원리 - 제1절 하나님의 이성성상.hwp"),
        "본문",
    )
    assert "창조원리" in meta["title"]


def test_extract_date_from_content():
    """텍스트 첫 부분에서 날짜 패턴 추출."""
    text = "1956년 10월 3일\n하나님의 섭리는..."
    meta = extract_metadata(Path("test.txt"), text)
    assert meta["date"] == "1956년 10월 3일"


def test_fallback_when_no_metadata():
    """메타데이터 없으면 빈 문자열."""
    meta = extract_metadata(Path("unknown.txt"), "본문만 있는 텍스트")
    assert meta["volume"] == ""
    assert meta["title"] == ""
    assert meta["date"] == ""


# --- classify_book_series ---


def test_classify_book_series_mother():
    """참어머님말씀 → mother_anthology."""
    assert classify_book_series(Path("/data/참어머님말씀/001권.pdf")) == "mother_anthology"


def test_classify_book_series_father():
    """문선명선생 말씀선집 → father_anthology."""
    assert classify_book_series(Path("/data/문선명선생 말씀선집/001권.pdf")) == "father_anthology"


def test_classify_book_series_specific_books():
    """천성경/평화경/원리강론 등 단일 책."""
    assert classify_book_series(Path("/data/3대경전(증보판)/천성경.docx")) == "cheonseong_gyeong"
    assert classify_book_series(Path("/data/3대경전(증보판)/평화경.txt")) == "pyeonghwa_gyeong"
    assert classify_book_series(Path("/data/원리강론/원리강론.txt")) == "wonri_gangron"
    assert classify_book_series(Path("/data/통일사상요강/통일사상요강.pdf")) == "tongil_thought"


def test_classify_book_series_chambumo_gyeong_and_changjo_wonri():
    """운영 업로드 파일명 그대로 — 참부모경.docx · 창조원리.docx. 원리강론 파일은 원리강론으로 남는다."""
    assert classify_book_series(Path("참부모경.docx")) == "chambumo_gyeong"
    assert classify_book_series(Path("창조원리.docx")) == "changjo_wonri"
    assert classify_book_series(Path("/data/원리강론/창조원리.txt")) == "wonri_gangron"


def test_classify_book_series_commemorative_2020():
    """2020 기념문집 — 파일명 규칙(01~18 + 공백/'-' + 제목 + " 인쇄용")으로 잡는다. macOS NFD 이름도 같다."""
    import unicodedata

    assert classify_book_series(Path("06-미래의 희망 퓨어워터 인쇄용.pdf")) == "commemorative_2020"
    assert classify_book_series(Path("/data/2020 기념문집/08 참부모님 기도 인쇄용.pdf")) == "commemorative_2020"
    nfd = unicodedata.normalize("NFD", "10 천일국 뜻길 인쇄용.pdf")
    assert classify_book_series(Path(nfd)) == "commemorative_2020"
    # 세트 밖 인쇄본·번호 범위 밖은 기념문집이 아니다
    assert classify_book_series(Path("세계평화통일가정연합 대사전 인쇄용.pdf")) == ""
    assert classify_book_series(Path("19 다른 책 인쇄용.pdf")) == ""
    assert parse_commemorative_2020("17 참부모님 100선 휘호 인쇄용.pdf") == (17, "참부모님 100선 휘호")
    assert parse_commemorative_2020("천성경.pdf") is None


def test_classify_book_series_default_empty():
    """매칭 실패 시 빈 문자열."""
    assert classify_book_series(Path("/data/기타/파일.txt")) == ""
