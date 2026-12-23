"""경전 목차 조회. content/ai-summaries 의 목차 JSON 만 읽는다(DB·원문 저장소 I/O 없음)."""

import json
from functools import lru_cache
from pathlib import Path

# 경전별 목차 구조(원문 없음). 발행 관리 목록과 원문 뷰 장 연결에 쓴다.
# 천성경은 편·장·절, 평화경은 편·연설문(제4편 14 만 장까지). 평화경 문단 번호는 연설문 안 1부터다.
# 참부모경은 편·장·절(말씀 번호는 절 안 1부터), 창조원리는 장(1)·절(6). 창조원리는 번호 없는 문단이라 "문단".
# slug 접두사는 경전마다 다르다: cheon- · peace- · chambumo- · changjo-.
TOC_DIR = Path(__file__).resolve().parents[4] / "content/ai-summaries"
WORKS = {
    "cheonseong": {"title": "천성경", "toc": "cheonseong-toc.json", "unit": "말씀"},
    "pyeonghwa": {"title": "평화경", "toc": "pyeonghwa-toc.json", "unit": "문단"},
    "chambumo": {"title": "참부모경", "toc": "chambumo-toc.json", "unit": "말씀"},
    "changjo": {"title": "창조원리", "toc": "changjo-toc.json", "unit": "문단"},
}


@lru_cache(maxsize=None)
def work_toc(work: str) -> tuple[dict, ...]:
    rows = json.loads((TOC_DIR / WORKS[work]["toc"]).read_text(encoding="utf-8"))
    return tuple(sorted(rows, key=lambda e: e["slug"]))


@lru_cache(maxsize=1)
def toc_index() -> dict[str, tuple[str, dict]]:
    """slug → (경전, 목차 행). 경전마다 slug 접두사가 달라 겹치지 않는다."""
    return {e["slug"]: (work, e) for work in WORKS for e in work_toc(work)}


def toc_entry(slug):
    return toc_index().get(slug, (None, None))[1]


def paragraph_label(slug):
    """근거 번호 이름. 평화경은 공식 문단 번호가 없어 "문단", 나머지는 "말씀"."""
    work = toc_index().get(slug, (None, None))[0]
    return WORKS[work]["unit"] if work else "말씀"
