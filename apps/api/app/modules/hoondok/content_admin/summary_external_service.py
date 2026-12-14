"""말씀 AI 요약 외부 AI 만들기 — 단위 원문 뽑기, 프롬프트 내보내기, 결과 검사·초안 저장.

원문은 Qdrant 적재본에서 서버가 단위 범위로 잘라 넣는다(관리자가 붙여넣은 원문을 믿지 않는다).
- 천성경: AI 훈독과 같은 절 추출(chapter_range + extract_jeol), 말씀 번호 그대로
- 참부모경·창조원리: volume_sections 의 단위 구간 + summary_unit_text
- 평화경: volume_sections 연설문(·장) 구간의 표시 문단에 1부터 순번 [가정 — 운영 원문으로 재확인 필요]
"""

from __future__ import annotations

import logging
import re

from app.core.config import settings
from app.core.errors import DomainError, InvalidError, NotFoundError
from app.modules.hoondok.content_admin.ai_daily_text import chapter_range, extract_jeol
from app.modules.hoondok.content_admin.evidence_text import join_chunks
from app.modules.hoondok.content_admin.summary_external_text import (
    MAX_UNITS,
    ExternalSummary,
    check_summary,
    external_prompt,
    parse_items,
)
from app.modules.hoondok.content_admin.summary_schemas import (
    SummaryExternalItem,
    SummaryExternalPrompt,
    SummaryExternalResult,
    SummaryExternalUnit,
    SummaryImagePlan,
    SummaryInput,
    SummarySource,
)
from app.modules.hoondok.content_admin.summary_service import (
    WORKS,
    chunk_point_id,
    normalize_status,
    toc_index,
    work_toc,
)
from app.modules.hoondok.content_admin.summary_unit_text import (
    DOCX_WORKS,
    UnitParagraph,
    find_unit_section,
    missing_numbers,
    paragraph_count,
    render,
    unit_chunk_span,
    unit_paragraphs,
)
from app.modules.hoondok.models import ContentRight
from app.modules.hoondok.reading.display_text import to_display_text
from app.modules.hoondok.summary_models import SummaryUnit
from app.modules.qdrant.filters import build_filter, field_match, field_range
from sqlmodel import select

logger = logging.getLogger(__name__)

EXTRACT_FAILED = "이 단위는 자동으로 원문을 찾지 못했어요"
# 천성경 편의 마지막 절은 장 끝 청크 너머까지 이어진다(AI 훈독 TAIL_CHUNKS 와 같은 실측값)
TAIL_CHUNKS = 15
NUMBER_PREFIX = re.compile(r"^(\d{1,3}) ")


def location_label(work: str, entry: dict) -> str:
    """group_title 겸 프롬프트 위치. 천성경·참부모경은 편 · 장 · 절, 평화경·창조원리는 편(장) · 항목."""
    if entry.get("jeol_no") is not None:
        return (
            f"제{entry['pyeon_no']}편 {entry['pyeon_title']} · 제{entry['jang_no']}장 {entry['jang_title']}"
            f" · {entry['jeol_no']}절 {entry['jeol_title']}"
        )
    if work == "changjo":
        return f"제{entry['pyeon_no']}장 {entry['pyeon_title']} · 제{entry['item_no']}절 {entry['item_title']}"
    label = f"제{entry['pyeon_no']}편 {entry['pyeon_title']} · {entry['item_no']}. {entry['item_title']}"
    if entry.get("toc_date"):
        label += f" ({entry['toc_date']})"
    if entry.get("chapter_no") is not None:
        label += f" · 제{entry['chapter_no']}장 {entry['chapter_title']}"
    return label


def _is_subheading(text: str) -> bool:
    return len(text) <= 60 and not text.rstrip().endswith((".", "?", "!", ")", "”", "’", "'", '"'))


class UnitSource:
    """단위 원문. paragraphs 는 번호(말씀·문단, 소제목은 None)와 글. spans 는 번호 → 시작 청크."""

    def __init__(self, work, entry, right, paragraphs: list[UnitParagraph], chunk_start: dict[int, int]):
        self.work = work
        self.entry = entry
        self.right = right
        self.paragraphs = paragraphs
        self.chunk_start = chunk_start

    @property
    def numbered(self) -> bool:
        return WORKS[self.work]["unit"] == "말씀"

    @property
    def count(self) -> int:
        return paragraph_count(self.paragraphs)

    @property
    def missing(self) -> tuple[int, ...]:
        return tuple(missing_numbers(self.paragraphs))

    @property
    def text(self) -> str:
        return render(self.paragraphs, self.numbered)

    def unit(self) -> SummaryExternalUnit:
        return SummaryExternalUnit(
            slug=self.entry["slug"],
            work=self.work,
            work_title=WORKS[self.work]["title"],
            location_label=f"{WORKS[self.work]['title']} {location_label(self.work, self.entry)}",
            paragraph_label=WORKS[self.work]["unit"],
            paragraph_count=self.count,
            missing_numbers=list(self.missing),
        )


def _chunk_starts(paragraphs: list[UnitParagraph], texts: list[str], lo: int) -> dict[int, int]:
    """번호 문단마다 그 글 앞머리가 든 첫 청크 번호. 못 찾으면 넣지 않는다(근거 미리보기만 빠진다)."""
    keys = ["".join(t.split()) for t in texts]
    result: dict[int, int] = {}
    cursor = 0
    for p in paragraphs:
        if p.number is None:
            continue
        head = "".join(p.text.split())[:30]
        for i in range(cursor, len(keys)):
            if head and head in keys[i]:
                result[p.number] = lo + i
                cursor = i
                break
    return result


class SummaryExternalService:
    def __init__(self, summaries, source_client=None):
        # summaries: SummaryService — 감사·관리자 응답·저장소를 같이 쓴다
        self.summaries = summaries
        self.repo = summaries.repo
        self.source_client = source_client

    async def right_for(self, work: str) -> ContentRight:
        """경전 이름(work_title)으로 원문 권리를 찾는다. 허용·전문 공개가 아니면 만들지 않는다."""
        rows = (
            (
                await self.repo.session.execute(
                    select(ContentRight).where(ContentRight.work_title == WORKS[work]["title"])
                )
            )
            .scalars()
            .all()
        )
        allowed = [r for r in rows if r.status == "allowed" and r.scope_full_text]
        if not allowed:
            raise InvalidError(f"{WORKS[work]['title']}: 원문 공개 권리(허용·전문)가 없어요")
        preferred = DOCX_WORKS.get(work, {}).get("volume")
        return next((r for r in allowed if r.volume == preferred), sorted(allowed, key=lambda r: r.volume)[0])

    async def chunks(self, volume: str, lo: int, hi: int) -> list[str]:
        """청크 [lo, hi] 원본을 읽기 순서로. 중간이 비면 이어 붙일 수 없어 실패로 본다."""
        if self.source_client is None:
            raise DomainError(status_code=503, detail="원문 저장소에 연결할 수 없어요")
        texts: dict[int, str] = {}
        offset = None
        flt = build_filter(must=[field_match("volume", volume), field_range("chunk_index", gte=lo, lte=hi)])
        try:
            while True:
                points, offset = await self.source_client.scroll(
                    settings.collection_name,
                    scroll_filter=flt,
                    with_payload=["chunk_index", "text"],
                    limit=256,
                    offset=offset,
                )
                for point in points:
                    payload = point.payload or {}
                    texts[int(payload["chunk_index"])] = str(payload.get("text") or "")
                if offset is None:
                    break
        except Exception:
            logger.exception("ai_summary source scroll failed")
            raise DomainError(status_code=503, detail="원문을 불러오지 못했어요. 다시 시도해 주세요") from None
        indices = sorted(texts)
        if not indices or indices != list(range(indices[0], indices[0] + len(indices))):
            raise InvalidError(EXTRACT_FAILED)
        return [texts[i] for i in indices]

    async def source(self, slug: str) -> UnitSource:
        work, entry = toc_index().get(slug, (None, None))
        if entry is None or work is None:
            raise NotFoundError(f"목차에 없는 단위예요: {slug}")
        right = await self.right_for(work)
        sections = list(await self.repo.sections(right.volume) or [])
        if work == "cheonseong":
            return await self._cheonseong(entry, right, sections)
        if work in DOCX_WORKS:
            spec = DOCX_WORKS[work]
            path = (
                [entry["pyeon_title"], entry["jang_title"], entry["jeol_title"]]
                if spec["unit_level"] == 3
                else [entry["pyeon_title"], entry["item_title"]]
            )
            index = find_unit_section(sections, path)
            if index is None:
                raise InvalidError(EXTRACT_FAILED)
            lo, hi = unit_chunk_span(sections, index)
            texts = await self.chunks(right.volume, lo, hi)
            paragraphs = unit_paragraphs(texts, path[-1], spec["numbered"])
            if paragraphs is None:
                raise InvalidError(EXTRACT_FAILED)
            return UnitSource(work, entry, right, paragraphs, _chunk_starts(paragraphs, texts, lo))
        return await self._pyeonghwa(entry, right, sections)

    async def _cheonseong(self, entry, right, sections) -> UnitSource:
        span = chapter_range(sections, entry)
        if span is None:
            raise InvalidError(EXTRACT_FAILED)
        rows = list(work_toc("cheonseong"))
        position = rows.index(entry)
        following = rows[position + 1] if position + 1 < len(rows) else None
        next_heading = (following["jeol_no"], following["jeol_title"]) if following else None
        lo = max(span[0] - 1, 0)
        texts = await self.chunks(right.volume, lo, span[1] + TAIL_CHUNKS - 1)
        found = extract_jeol(texts, entry["jeol_no"], entry["jeol_title"], next_heading, 1, entry["paragraph_count"])
        if found is None:
            raise InvalidError(EXTRACT_FAILED)
        paragraphs = []
        for text in found:
            matched = NUMBER_PREFIX.match(text)
            paragraphs.append(UnitParagraph(int(matched.group(1)) if matched else None, text))
        return UnitSource("cheonseong", entry, right, paragraphs, _chunk_starts(paragraphs, texts, lo))

    async def _pyeonghwa(self, entry, right, sections) -> UnitSource:
        path = [entry["pyeon_title"], entry["item_title"]]
        if entry.get("chapter_title"):
            path.append(entry["chapter_title"])
        index = find_unit_section(sections, path)
        if index is None and len(path) == 3:
            index = find_unit_section(sections, path[:2])
        if index is None:
            raise InvalidError(EXTRACT_FAILED)
        section = sections[index]
        lo, hi = section.start_chunk_index, section.end_chunk_index
        texts = await self.chunks(right.volume, lo, hi)
        shown = [p for p in to_display_text(None, join_chunks(texts)).split("\n\n") if p.strip()]
        paragraphs, number = [], 0
        for text in shown:
            if _is_subheading(text):
                paragraphs.append(UnitParagraph(None, text))
            else:
                number += 1
                paragraphs.append(UnitParagraph(number, text))
        if not number:
            raise InvalidError(EXTRACT_FAILED)
        return UnitSource("pyeonghwa", entry, right, paragraphs, _chunk_starts(paragraphs, texts, lo))

    # --- 프롬프트 ---

    async def prompt(self, slugs: list[str]) -> SummaryExternalPrompt:
        if len(set(slugs)) != len(slugs):
            raise InvalidError("같은 단위를 두 번 고를 수 없어요")
        if len(slugs) > MAX_UNITS:
            raise InvalidError(f"한 번에 {MAX_UNITS}개 단위까지 맡길 수 있어요")
        sources = [await self.source(slug) for slug in slugs]
        units = [s.unit() for s in sources]
        prompt = external_prompt(
            [
                (u.slug, u.location_label, u.paragraph_label, u.paragraph_count, s.text, s.missing)
                for u, s in zip(units, sources)
            ]
        )
        return SummaryExternalPrompt(items=units, prompt=prompt)

    # --- 검사·가져오기 ---

    async def check(self, raw: str, strict: bool) -> tuple[SummaryExternalResult, list]:
        """원소마다 따로 검사한다. 저장하지 않는다. 두 번째 값은 (결과, 원문) — 가져오기가 쓴다."""
        values = parse_items(raw, strict)
        units = {u.slug: u for u in await self.repo.units()}
        items, passed, seen = [], [], set()
        for index, value in enumerate(values):
            slug = value.get("slug") if isinstance(value, dict) else None
            item = SummaryExternalItem(index=index, slug=slug if isinstance(slug, str) else None, ok=False)
            if not isinstance(slug, str) or slug not in toc_index():
                item.errors.append("slug 가 목차에 없어요. 프롬프트의 단위 slug 를 그대로 써 주세요")
                items.append(item)
                continue
            if slug in seen:
                item.errors.append("같은 slug 가 두 번 있어요")
                items.append(item)
                continue
            seen.add(slug)
            try:
                source = await self.source(slug)
            except DomainError as exc:
                if exc.status_code >= 500:
                    raise
                item.errors.append(str(exc.detail))
                items.append(item)
                continue
            item.unit = source.unit()
            existing = units.get(slug)
            if existing:
                item.existing_unit_id = existing.id
                item.existing_version = existing.version
                item.existing_status = normalize_status(existing.review_status)
                item.existing_published = existing.published_revision_id is not None
            summary, errors, warnings = check_summary(
                value, strict, source.count, item.unit.paragraph_label, source.text, source.missing
            )
            item.errors, item.warnings = errors, warnings
            if summary is not None:
                item.ok = True
                item.title, item.lead = summary.title, summary.lead
                item.image_plans = [SummaryImagePlan(**i.model_dump()) for i in summary.images]
                passed.append((item, summary, source))
            items.append(item)
        return SummaryExternalResult(items=items), passed

    def payload(self, summary: ExternalSummary, source: UnitSource, source_label: str, base: dict | None) -> SummaryInput:
        """외부 결과 → 작업본. 이미 올린 그림(images·자산)은 유지하고 대체 텍스트·설명만 새 계획으로 바꾼다."""
        work, entry, right = source.work, source.entry, source.right
        plans = {i.kind: i for i in summary.images}
        images = []
        for image in (base or {}).get("images", []):
            plan = plans.get(image["kind"])
            images.append(dict(image, alt=plan.alt, caption=plan.caption) if plan else image)
        evidence = []
        for e in summary.evidence:
            chunk = source.chunk_start.get(e.from_)
            evidence.append(
                {
                    "claim": e.claim,
                    "from": e.from_,
                    "to": e.to,
                    "chunk_index": chunk,
                    "chunk_id": chunk_point_id(right.volume, chunk) if chunk is not None else None,
                }
            )
        label = location_label(work, entry)
        rows = list(work_toc(work))
        return SummaryInput.model_validate(
            {
                "content_right_id": right.id,
                "slug": entry["slug"],
                "group_title": label,
                "position": rows.index(entry) + 1,
                "title": summary.title,
                "lead": summary.lead,
                "key_points": summary.key_points,
                "body": summary.body,
                "body_version": (base or {}).get("body_version", 1),
                "evidence": evidence,
                "reflection_questions": summary.reflection_questions,
                "uncertainty": summary.uncertainty,
                "source": SummarySource(
                    edition=right.volume,
                    locator=f"{label} · {WORKS[work]['unit']} 1–{source.count}",
                    paragraph_from=1,
                    paragraph_to=source.count,
                ),
                "images": images,
                "generation": {"text_model": source_label[:100]},
                "image_plans": [i.model_dump() for i in summary.images],
            }
        )

    async def import_(self, raw, strict, source_label, versions, audit, actor) -> SummaryExternalResult:
        """검사를 다시 하고 통과한 건만 초안으로 저장한다. 있던 단위는 작업본만 덮어쓰고(공개본 유지) 상태는 초안."""
        result, passed = await self.check(raw, strict)
        for item, summary, source in passed:
            if item.existing_unit_id is None:
                data = self.payload(summary, source, source_label, None)
                unit = SummaryUnit(
                    content_right_id=data.content_right_id, slug=data.slug, draft=data.model_dump(mode="json")
                )
                await self.summaries.audit(unit, audit, actor, "import")
                item.saved, item.action, item.unit_id = True, "created", unit.id
                continue
            unit = await self.summaries.unit(item.existing_unit_id, True)
            expected = versions.get(unit.slug)
            if expected is None or expected != unit.version:
                item.ok = False
                item.errors.append("다른 관리자가 그 사이 고쳤거나 version 이 없어요. 다시 검사해 주세요")
                continue
            if unit.content_right_id != source.right.id:
                item.ok = False
                item.errors.append("기존 요약과 원문 저작물이 달라 덮어쓸 수 없어요")
                continue
            data = self.payload(summary, source, source_label, unit.draft)
            await self.summaries.check_assets(unit, data)
            unit.draft = data.model_dump(mode="json")
            unit.review_status = "draft"
            unit.version += 1
            await self.summaries.audit(unit, audit, actor, "import_overwrite")
            item.saved, item.action, item.unit_id = True, "overwritten", unit.id
        return result
