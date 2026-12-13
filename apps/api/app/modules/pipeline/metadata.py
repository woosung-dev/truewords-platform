"""메타데이터 추출 + source 분류. 파일명/경로/텍스트에서 volume, title, date, source를 추출."""

import re
from pathlib import Path

# 권번호 패턴: "001권", "제123권", 숫자 3자리 등
_VOLUME_PATTERNS = [
    re.compile(r"(\d{1,3})권"),          # 001권, 123권
    re.compile(r"제(\d{1,3})권"),         # 제1권
    re.compile(r"^(\d{3})[^\d]"),         # 001_제목.pdf
]

# 날짜 패턴
_DATE_PATTERNS = [
    re.compile(r"\d{4}년\s*\d{1,2}월\s*\d{1,2}일"),   # 1956년 10월 3일
    re.compile(r"\d{4}\.\d{1,2}\.\d{1,2}"),             # 1956.10.3
    re.compile(r"\d{4}-\d{1,2}-\d{1,2}"),               # 1956-10-3
]

# source 분류 규칙: 폴더명 키워드 → 카테고리 key (admin DB data_source_categories.key 와 일치)
# 우선순위 순서대로 매칭 — 먼저 매칭된 규칙이 적용됨.
# 카테고리 키 정의 (admin DB):
#   L: 원리강론
#   M: 3대 경전
#   N: 자서전
#   O: 말씀선집 (문선명선생)
#   B: 어머니말씀 (참어머님 말씀정선집)
#   P: 참부모론 총론
#   Q: 통일사상요강
#   D: 용어사전 (현재 데이터 없음)
#   R: 최근 현장 말씀 (2024~) (현재 데이터 없음, year 추출로 동적 감지 가능)
#   T: 이벤트·현장 행사 말씀 (현재 데이터 없음)
_SOURCE_RULES = [
    # 더 구체적인 키워드 먼저 매칭 (참어머님말씀 → B 가 말씀선집 → O 보다 우선)
    (["참어머님말씀", "참어머님 말씀"], "B"),         # 어머니말씀
    (["문선명선생 말씀선집"], "O"),                    # 말씀선집 (Father's anthology)
    (["참부모님 자서전", "자서전"], "N"),              # 자서전
    (["3대경전", "천성경", "평화경", "참부모경"], "M"),  # 3대 경전
    (["참부모론"], "P"),                               # 참부모론 총론
    (["통일사상요강"], "Q"),                            # 통일사상요강
    (["원리강론"], "L"),                                # 원리강론
]


# 책 시리즈 분류 — 같은 권번호("001")라도 다른 책일 수 있어
# Phase 3 dev-log 53 권고로 별도 필드 분리. payload 확장 필드 (extra="ignore" 활용).
_BOOK_SERIES_RULES = [
    (["참어머님말씀", "참어머님 말씀정선집", "참어머님 말씀"], "mother_anthology"),
    (["문선명선생 말씀선집", "말씀선집"], "father_anthology"),
    (["천성경"], "cheonseong_gyeong"),
    (["평화경"], "pyeonghwa_gyeong"),
    (["참부모경"], "chambumo_gyeong"),
    (["원리강론"], "wonri_gangron"),
    # 창조원리(원리강론 전편 제1장 단행본). 원리강론 규칙 뒤에 두어 "원리강론 … 창조원리" 파일은 원리강론으로 남긴다.
    (["창조원리"], "changjo_wonri"),
    (["통일사상요강"], "tongil_thought"),
    (["참부모님 자서전"], "chambumo_autobiography"),
    (["참부모론"], "chambumo_theology"),
]


def extract_metadata(filepath: Path, text: str) -> dict:
    """파일명 + 텍스트에서 메타데이터 추출."""
    filename = filepath.stem

    volume = _extract_volume(filename)
    title = _extract_title(filename)
    date = _extract_date(text)

    return {"volume": volume, "title": title, "date": date}


def derive_volume(volume_key: str) -> str:
    """파일명(volume_key)에서 운영 payload 용 ``volume`` 문자열을 도출.

    Standard 적재 (data_router) 와 Batch 적재 (batch_service) 양쪽이 동일한
    규칙을 사용하도록 단일 진입점으로 유지한다.

    - 권번호 패턴 매칭되면 zfill(3) 결과 반환 (예: ``"56권"`` → ``"056"``)
    - 매칭 실패 시 ``volume_key`` 자체를 fallback (예: ``"천성경 (증보판).docx"``)

    Args:
        volume_key: NFC 정규화된 파일명(확장자 포함 가능). Batch 모드의
            ``BatchJob.volume_key`` 또는 standard 모드의 ``volume_key``.

    Returns:
        Qdrant payload 의 ``volume`` 필드에 들어갈 문자열.
    """
    extracted = _extract_volume(volume_key)
    return extracted or volume_key


def classify_source(filepath: Path) -> str:
    """폴더 경로 기반 source 분류 — admin 카테고리 키 (L/M/N/O/B/P/Q) 반환.

    NFC/NFD 정규화 후 매칭하여 macOS 파일시스템 한글 표현 차이 흡수.
    매칭 실패 시 빈 문자열 반환 (이전: "B" fallback). 호출자 (data_router /
    배치 스크립트) 가 user-supplied source 우선이고 본 함수는 자동 분류 fallback.
    """
    import unicodedata
    path_str = unicodedata.normalize("NFC", str(filepath))
    for keywords, source in _SOURCE_RULES:
        for kw in keywords:
            kw_nfc = unicodedata.normalize("NFC", kw)
            if kw_nfc in path_str:
                return source
    return ""


# 2020 기념문집(천지인참부모 성탄 100주년·천주성혼 60주년 기념문집, 01~18권 세트).
# 파일명에 책 이름 키워드가 없어 이름 규칙으로 잡는다 — "06-미래의 희망 퓨어워터 인쇄용.pdf",
# "07 신종족메시아와 천보원 비전 인쇄용.pdf": 두 자리 권 번호(01~18) + 공백 또는 '-' + 책 제목 + " 인쇄용".
COMMEMORATIVE_2020 = "commemorative_2020"
_COMMEMORATIVE_2020_FILE = re.compile(
    r"^(?P<number>0[1-9]|1[0-8])(?:\s*-\s*|\s+)(?P<title>\S.*?)\s+인쇄용(?:\.pdf)?$",
    re.IGNORECASE,
)


def parse_commemorative_2020(name: str) -> tuple[int, str] | None:
    """기념문집 파일명 → (권 번호, 책 제목). 규칙에 맞지 않으면 None.

    >>> parse_commemorative_2020("06-미래의 희망 퓨어워터 인쇄용.pdf")
    (6, '미래의 희망 퓨어워터')
    """
    import unicodedata

    matched = _COMMEMORATIVE_2020_FILE.match(unicodedata.normalize("NFC", name).strip())
    if matched is None:
        return None
    return int(matched.group("number")), matched.group("title").strip()


def classify_book_series(filepath: Path) -> str:
    """폴더/파일명 기반 책 시리즈 분류 — Phase 3 dev-log 53 권고.

    같은 권번호("001")라도 다른 책일 수 있어 (참어머님 말씀정선집 1권 vs
    문선명선생 말씀선집 001권) 별도 필드로 분리. payload 확장 필드.

    매칭 실패 시 빈 문자열.
    """
    import unicodedata
    # 기념문집 이름 규칙이 가장 구체적이라 먼저 본다(책 제목에 다른 시리즈 키워드가 섞여도 기념문집이다).
    if parse_commemorative_2020(filepath.name) is not None:
        return COMMEMORATIVE_2020
    path_str = unicodedata.normalize("NFC", str(filepath))
    for keywords, series in _BOOK_SERIES_RULES:
        for kw in keywords:
            kw_nfc = unicodedata.normalize("NFC", kw)
            if kw_nfc in path_str:
                return series
    return ""


def _extract_volume(filename: str) -> str:
    """파일명에서 권번호 추출."""
    for pattern in _VOLUME_PATTERNS:
        match = pattern.search(filename)
        if match:
            return match.group(1).zfill(3)
    return ""


def _extract_title(filename: str) -> str:
    """파일명에서 제목 추출. 권번호/확장자를 제거한 나머지."""
    # "원리강론 전편 - 제1장 창조원리 - 제1절 ..." → 그대로 제목으로 사용
    # "001권" 같은 순수 번호만 있으면 빈 문자열
    cleaned = re.sub(r"\d{1,3}권", "", filename).strip(" -_")
    # 숫자만 남았거나, 의미 없는 짧은 이름이면 제목 없음
    if re.fullmatch(r"\d*", cleaned) or len(cleaned) < 2:
        return ""
    # 한글/한자가 포함되지 않은 단순 영문 파일명은 제목으로 취급하지 않음
    if not re.search(r"[가-힣\u4e00-\u9fff]", cleaned):
        return ""
    return cleaned


def _extract_date(text: str) -> str:
    """텍스트 첫 500자에서 날짜 패턴 추출."""
    head = text[:500]
    for pattern in _DATE_PATTERNS:
        match = pattern.search(head)
        if match:
            return match.group(0)
    return ""
