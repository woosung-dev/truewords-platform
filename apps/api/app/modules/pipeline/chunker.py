"""텍스트 청킹. 한국어 종결어미를 우선하는 재귀 분할."""

from dataclasses import dataclass


@dataclass
class Chunk:
    text: str
    volume: str
    chunk_index: int
    source: list[str] | str = ""
    title: str = ""
    date: str = ""
    prefix_text: str = ""  # Anthropic Contextual Retrieval prefix (옵션 B)
    # Hierarchical (Parent-Child) chunking — child chunk 가 자기 parent 의
    # 본문/index 를 부착해서 검색 매칭은 child 로, LLM 컨텍스트는 parent 로 분리.
    parent_text: str = ""
    parent_chunk_index: int = -1


# =====================================================================
# Phase 2.3 (dev-log 50) — Recursive 청킹 PoC (langchain RecursiveCharacterTextSplitter)
# Phase 2.4 (dev-log 51, 2026-04-30) — v5 운영 기본 채택.
# =====================================================================

# Recursive 파라미터 — 사용자 자료 ★★★★★ "안전한 default"
_RECURSIVE_CHUNK_SIZE = 700  # 한글 글자 수 기준
_RECURSIVE_CHUNK_OVERLAP = 150  # ~21% overlap

# 한국어 종결어미 우선순위 (단락 → 종결어미 → 일반 문장 → 공백 → 글자)
_RECURSIVE_SEPARATORS = [
    "\n\n",  # 단락 경계
    "\n",  # 줄바꿈
    "다. ",  # 한국어 평서문 종결
    "니다. ",  # 한국어 격식체 종결
    "까? ",  # 한국어 의문문 종결
    "요. ",  # 한국어 비격식·구어체 종결
    "라. ",  # 한국어 명령·간접 인용 종결
    ". ",  # 일반 마침표
    " ",  # 공백
    "",  # 글자 단위 fallback
]


def chunk_recursive(
    text: str,
    volume: str,
    source: str | list[str] = "",
    title: str = "",
    date: str = "",
) -> list[Chunk]:
    """RecursiveCharacterTextSplitter 기반 청킹 (한국어 종결어미 우선순위).

    ✅ 운영 기본 (dev-log 51, 2026-04-30 — malssum_poc_v5).

    chunk_size=700, overlap=150, 한국어 종결 separators.
    PARAGRAPH/SENTENCE 사이 중간 입자 — paragraph 정보 밀도 + sentence 검색 정확도 균형 시도.
    """
    if not text.strip():
        return []
    from langchain_text_splitters import RecursiveCharacterTextSplitter

    splitter = RecursiveCharacterTextSplitter(
        chunk_size=_RECURSIVE_CHUNK_SIZE,
        chunk_overlap=_RECURSIVE_CHUNK_OVERLAP,
        length_function=len,
        keep_separator=True,
        separators=_RECURSIVE_SEPARATORS,
    )
    pieces = splitter.split_text(text)
    return [
        Chunk(
            text=p,
            volume=volume,
            chunk_index=i,
            source=source,
            title=title,
            date=date,
        )
        for i, p in enumerate(pieces)
        if p.strip()
    ]
