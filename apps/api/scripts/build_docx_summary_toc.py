"""docx 경전(참부모경·창조원리)의 AI 요약 목차 JSON 을 만든다. 원문은 담지 않는다.

운영 적재와 같은 python-docx 추출 + 700/150 청크로 목차(section_rules)를 뽑고, 단위마다 말씀·문단 수를 센다.

uv run python scripts/build_docx_summary_toc.py chambumo_gyeong /path/참부모경.docx
uv run python scripts/build_docx_summary_toc.py changjo_wonri /path/창조원리.docx
"""

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from app.modules.hoondok.content_admin.summary_unit_text import (  # noqa: E402
    DOCX_WORKS,
    paragraph_count,
    unit_chunk_span,
    unit_paragraphs,
)
from app.modules.hoondok.reading.section_rules import extract_sections  # noqa: E402
from app.modules.pipeline.chunker import chunk_recursive  # noqa: E402
from app.modules.pipeline.extractor import extract_text  # noqa: E402


# summary_service.TOC_DIR 와 같은 폴더(설정을 읽지 않으려고 여기서 다시 적는다)
TOC_DIR = Path(__file__).resolve().parents[1] / "content/ai-summaries"


class Row:
    def __init__(self, item, position):
        self.position = position
        self.level = item["level"]
        self.title = item["title"]
        self.start_chunk_index = item["start_chunk_index"]
        self.end_chunk_index = item["end_chunk_index"]


def build(work: str, docx: Path) -> list[dict]:
    spec = DOCX_WORKS[work]
    chunks = [(c.chunk_index, c.text) for c in chunk_recursive(extract_text(docx), docx.name)]
    sections = [Row(s, i + 1) for i, s in enumerate(extract_sections(spec["series"], chunks))]
    texts = [text for _, text in chunks]
    rows, numbers = [], {1: 0, 2: 0, 3: 0}
    titles: dict[int, str] = {}
    for index, section in enumerate(sections):
        level = section.level
        # 머리말·주요 섭리 실록처럼 번호 없는 1단계 항목은 편 번호를 세지 않는다
        if level == 1 and section.title in spec.get("unnumbered", ()):
            titles[1] = ""
            continue
        numbers[level] += 1
        for deeper in (2, 3):
            if deeper > level:
                numbers[deeper] = 0
        titles[level] = section.title
        if level != spec["unit_level"] or not titles.get(1):
            continue
        lo, hi = unit_chunk_span(sections, index)
        paragraphs = unit_paragraphs(texts[lo : hi + 1], section.title, spec["numbered"])
        if paragraphs is None:
            raise SystemExit(f"원문을 찾지 못한 단위: {section.title}")
        if spec["unit_level"] == 3:
            rows.append(
                {
                    "slug": f"{spec['prefix']}-{numbers[1]:02d}-{numbers[2]:02d}-{numbers[3]:02d}",
                    "pyeon_no": numbers[1],
                    "pyeon_title": titles[1],
                    "jang_no": numbers[2],
                    "jang_title": titles[2],
                    "jeol_no": numbers[3],
                    "jeol_title": section.title,
                    "paragraph_count": paragraph_count(paragraphs),
                }
            )
        else:
            rows.append(
                {
                    "slug": f"{spec['prefix']}-{numbers[1]:02d}-{numbers[2]:02d}",
                    "pyeon_no": numbers[1],
                    "pyeon_title": titles[1],
                    "item_no": numbers[2],
                    "item_title": section.title,
                    "toc_date": None,
                    "chapter_no": None,
                    "chapter_title": None,
                    "paragraph_count": paragraph_count(paragraphs),
                }
            )
    return rows


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("work", choices=sorted(DOCX_WORKS))
    parser.add_argument("docx")
    args = parser.parse_args()
    result = build(args.work, Path(args.docx))
    out = TOC_DIR / DOCX_WORKS[args.work]["toc"]
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{out.name}: {len(result)}개 단위")
