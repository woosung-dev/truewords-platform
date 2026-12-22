"""관리자 AI 훈독 콘텐츠 — 원문 절 추출, 비동기 생성, 편집, 날짜별 편성.

생성은 1건 2분 남짓 걸려 요청 안에서 기다리지 않는다. 요청은 `generating` 행을 커밋하고 돌려주며,
백그라운드 작업이 **새 DB 세션**으로 결과를 채운다. 늦게 끝난 옛 생성이 다시 생성한 결과를 덮지 않게
작업은 시작할 때의 `version` 이 그대로일 때만 쓴다.
"""

import asyncio
import logging
import uuid
from collections.abc import Awaitable, Callable
from datetime import date, timedelta
from pathlib import Path
from time import monotonic, perf_counter

from pydantic import ValidationError

from app.core.common.clock import today_kst, utcnow
from app.core.common.database import async_session_factory
from app.core.common.gemini import generate_text
from app.core.config import settings
from app.core.errors import ConflictError, DomainError, InvalidError, NotFoundError
from app.modules.hoondok.ai_daily_models import AI_DAILY_VOLUME, AiDailyContent, AiDailyImage, AiDailySchedule
from app.modules.hoondok.content_admin.ai_daily_image_prompt import (
    DEFAULT_PLACEMENT,
    draft_image_prompt,
    image_prompt,
)
from app.modules.hoondok.content_admin.ai_daily_prompt import (
    EXTERNAL_PREFIX,
    SCHEMA,
    SYSTEM,
    build_prompt,
    draft_warnings,
    external_batch_prompt,
    external_prompt,
    parse_external,
    parse_external_batch,
    validate_draft,
)
from app.modules.hoondok.content_admin.ai_daily_repository import AiDailyRepository, AirStats
from app.modules.hoondok.content_admin.ai_daily_schemas import (
    MAX_SCHEDULE_SPAN,
    AiDailyBatchCheck,
    AiDailyBatchCheckItem,
    AiDailyCreate,
    AiDailyDraft,
    AiDailyImagePrompt,
    AiDailyImageUpdate,
    AiDailyImport,
    AiDailyImportPreview,
    AiDailyPreview,
    AiDailyPrompt,
    AiDailyPromptBatch,
    AiDailyRange,
    AiDailyResponse,
    AiDailyScheduleContent,
    AiDailyScheduleDay,
    AiDailyTocItem,
    AiDailyToday,
)
from app.modules.hoondok.content_admin.ai_daily_schemas import AiDailyImage as AiDailyImageOut
from app.modules.hoondok.content_admin.ai_daily_text import (
    extract_jeol,
    jeol_window,
    numbered,
    quote_matches,
    start_chunk,
)
from app.modules.hoondok.content_admin.scripture_toc import work_toc
from app.modules.hoondok.content_admin.source_chunks import read_chunks
from app.modules.hoondok.media import read_image

logger = logging.getLogger(__name__)

# 글(행)별 오늘 구간 시작 청크 번호. 홈·묵상·서고가 매번 오늘 글을 부르므로 원문은 글마다 한 번만 읽는다.
# 원문을 읽고도 못 찾은 결과(None)도 담는다 — 매 요청마다 장 전체를 다시 읽지 않게. 원문을 다시 넣으면 재시작으로 비워진다 [가정]
_START_CHUNKS: dict[tuple[uuid.UUID, str, int], int | None] = {}
# 원문 저장소가 느리거나 실패한 글은 이 시각(monotonic)까지 다시 묻지 않고 None 을 준다 — 장애 동안 요청마다 기다리지 않게
_START_RETRY_AT: dict[tuple[uuid.UUID, str, int], float] = {}
# 오늘 응답이 원문 위치를 기다리는 최대 시간(초)과 실패 뒤 다시 묻기까지의 간격(초) [가정]
START_CHUNK_TIMEOUT = 1.5
START_CHUNK_RETRY_AFTER = 60.0

VOLUME = AI_DAILY_VOLUME
WORK = "cheonseong"
# 한 번에 만드는 말씀 수 상한 [가정] — 하루 7분 훈독 분량
MAX_PARAGRAPHS = 10
# 일시 오류(429·5xx·시간 초과) 재시도 간격(초). 3회 재시도.
RETRY_DELAYS = (5.0, 15.0, 45.0)
RETRY_CODES = {429, 500, 503, 504}

EXTRACT_FAILED = "이 절은 자동으로 원문을 찾지 못했어요"
QUOTE_MISMATCH = "오늘의 문장이 원문과 다릅니다"
TARGET_TABLE = "hoondok_ai_daily_contents"
MAX_IMAGES = 4
IMAGE_NOT_FOUND = "그림을 찾을 수 없어요"
ON_AIR = "오늘이나 앞으로 편성된 날이 있어요. 먼저 편성표에서 빼 주세요"
NO_RIGHT = "이 책은 원문 공개 권리가 없어요"
TOPIC_NEEDS_SCHEDULE = "편성된 날에만 주제를 정할 수 있어요"

# 백그라운드 생성 작업의 강한 참조. 참조가 없으면 이벤트 루프가 끝나기 전 작업이 수거될 수 있다.
_JOBS: set[asyncio.Task] = set()

GenerateFn = Callable[..., Awaitable[str]]


def toc() -> tuple[dict, ...]:
    return work_toc(WORK)


def neighbor_ranges(
    ranges: list[tuple[int, int]], start: int, end: int
) -> tuple[AiDailyRange | None, AiDailyRange | None]:
    """[start, end] 바로 앞·뒤 구간. 겹치는 구간(같은 범위를 다시 만든 글 포함)은 세지 않는다.
    앞은 끝이 가장 늦은 것, 뒤는 시작이 가장 이른 것이고 그것도 같으면 짧은 쪽이다."""
    prev = max((r for r in ranges if r[1] < start), key=lambda r: (r[1], r[0]), default=None)
    nxt = min((r for r in ranges if r[0] > end), key=lambda r: (r[0], r[1]), default=None)
    return (
        AiDailyRange(paragraph_from=prev[0], paragraph_to=prev[1]) if prev else None,
        AiDailyRange(paragraph_from=nxt[0], paragraph_to=nxt[1]) if nxt else None,
    )


def location_label(entry: dict, start: int, end: int) -> str:
    """화면 위치 이름이자 생성 프롬프트 첫 줄."""
    return (
        f"천성경 제{entry['pyeon_no']}편 {entry['pyeon_title']} · 제{entry['jang_no']}장 {entry['jang_title']}"
        f" · {entry['jeol_no']}절 {entry['jeol_title']} · 말씀 {start}–{end}"
    )


def numbered_error(index: int, exc: DomainError) -> DomainError:
    """여러 건 중 어느 것이 틀렸는지 알려 준다. 원문 저장소 장애(5xx)는 그대로 둔다."""
    if exc.status_code >= 500:
        return exc
    return DomainError(status_code=400, detail=f"{index + 1}번째 범위: {exc.detail}")


def is_transient(exc: BaseException) -> bool:
    if isinstance(exc, TimeoutError):
        return True
    return getattr(exc, "code", None) in RETRY_CODES


def failure_message(exc: BaseException) -> str:
    if isinstance(exc, TimeoutError):
        return "모델 응답 시간이 지났어요. 다시 생성해 주세요"
    if isinstance(exc, ValidationError):
        return "모델 응답 형식이 맞지 않아요. 다시 생성해 주세요"
    code = getattr(exc, "code", None)
    if code is not None:
        return f"모델 호출 실패({code}). 다시 생성해 주세요"
    return f"생성 실패({type(exc).__name__}). 다시 생성해 주세요"


def image_url(image: AiDailyImage, admin: bool) -> str:
    prefix = "/admin" if admin else ""
    return f"/api/backend{prefix}/hoondok/ai-daily/{image.content_id}/images/{image.id}"


def to_schedule_content(row: AiDailyContent) -> AiDailyScheduleContent:
    return AiDailyScheduleContent(
        id=row.id,
        title=(row.draft or {}).get("title"),
        location_label=row.location_label,
        status=row.status,  # pyright: ignore[reportArgumentType]
        quote_ok=row.quote_ok,
    )


def to_image(image: AiDailyImage, admin: bool) -> AiDailyImageOut:
    return AiDailyImageOut(
        id=image.id,
        url=image_url(image, admin),
        width=image.width,
        height=image.height,
        placement=image.placement,  # pyright: ignore[reportArgumentType]
        caption=image.caption,
        sort_order=image.sort_order,
        kind=image.kind,  # pyright: ignore[reportArgumentType]
    )


def to_response(
    row: AiDailyContent, images: list[AiDailyImage] | None = None, stats: AirStats | None = None
) -> AiDailyResponse:
    draft = AiDailyDraft.model_validate(row.draft) if row.draft else None
    air_count, last_aired, next_aired, _ = stats or (0, None, None, None)
    return AiDailyResponse(
        id=row.id,
        toc_slug=row.toc_slug,
        location_label=row.location_label,
        paragraph_from=row.paragraph_from,
        paragraph_to=row.paragraph_to,
        title=draft.title if draft else None,
        status=row.status,  # pyright: ignore[reportArgumentType]
        quote_ok=row.quote_ok,
        air_count=air_count,
        last_aired=last_aired,
        next_aired=next_aired,
        generated_at=row.generated_at,
        updated_at=row.updated_at,
        volume=row.volume,
        source_paragraphs=row.source_paragraphs,
        error_message=row.error_message,
        model=row.model,
        generation_started_at=row.generation_started_at,
        generation_seconds=row.generation_seconds,
        draft=draft,
        version=row.version,
        created_at=row.created_at,
        images=[to_image(image, True) for image in images or []],
    )


class AiDailyService:
    def __init__(
        self,
        repo: AiDailyRepository,
        source_client=None,
        generate: GenerateFn = generate_text,
        session_factory=async_session_factory,
        start_job: Callable[[uuid.UUID, int], None] | None = None,
        start_batch: Callable[[list[tuple[uuid.UUID, int]]], None] | None = None,
        retry_delays: tuple[float, ...] = RETRY_DELAYS,
        media_dir: str | Path | None = None,
    ):
        self.repo = repo
        self.source_client = source_client
        self.generate = generate
        self.session_factory = session_factory
        self.start_job = start_job or self.spawn
        self.start_batch = start_batch or self.spawn_batch
        self.retry_delays = retry_delays
        self.media_dir = Path(media_dir or settings.hoondok_ai_daily_media_dir)

    # --- 원문 ---

    def entry(self, slug: str) -> dict:
        for row in toc():
            if row["slug"] == slug:
                return row
        raise NotFoundError("목차에 없는 절입니다")

    def check_range(self, entry: dict, start: int, end: int) -> None:
        if not 1 <= start <= end <= entry["paragraph_count"]:
            raise InvalidError(f"말씀 범위는 1–{entry['paragraph_count']} 안에서 시작 ≤ 끝이어야 해요")
        if end - start + 1 > MAX_PARAGRAPHS:
            raise InvalidError(f"한 번에 말씀 {MAX_PARAGRAPHS}개까지 만들 수 있어요")

    async def chunks(self, lo: int, hi: int) -> list[str]:
        """청크 [lo, hi] 원본을 읽기 순서로. 규칙은 source_chunks.read_chunks 가 갖는다."""
        return await read_chunks(self.source_client, VOLUME, lo, hi, label="ai_daily", extract_failed=EXTRACT_FAILED)

    async def source(self, slug: str, start: int, end: int, sections: list | None = None) -> tuple[dict, list[str]]:
        """sections 를 넘기면 그것을 쓴다 — 여러 범위를 한 번에 뽑을 때 같은 목차를 범위마다 다시 읽지 않는다."""
        entry = self.entry(slug)
        self.check_range(entry, start, end)
        if sections is None:
            sections = await self.repo.sections(VOLUME)
        window = jeol_window(sections, entry, toc())
        if window is None:
            raise InvalidError(EXTRACT_FAILED)
        lo, hi, next_heading = window
        chunks = await self.chunks(lo, hi)
        paragraphs = extract_jeol(chunks, entry["jeol_no"], entry["jeol_title"], next_heading, start, end)
        if paragraphs is None:
            raise InvalidError(EXTRACT_FAILED)
        return entry, paragraphs

    async def start_chunk_index(self, row: AiDailyContent) -> int | None:
        """오늘 구간 첫 말씀이 든 원문 청크 번호. 원문을 못 읽거나 못 찾으면 None — 오늘 응답은 이것 때문에 실패하지 않는다.

        원문 저장소는 START_CHUNK_TIMEOUT 초까지만 기다린다. 시간 초과·저장소 오류·원문이 비거나 끊긴 경우는 일시 상태로 보고
        캐시하지 않되 START_CHUNK_RETRY_AFTER 초 동안은 다시 묻지 않는다. 원문을 읽고도 못 찾은 결과는 None 으로 캐시한다."""
        key = (row.id, row.toc_slug, row.paragraph_from)
        if key in _START_CHUNKS:
            return _START_CHUNKS[key]
        if monotonic() < _START_RETRY_AT.get(key, 0.0):
            return None
        first = next(iter(numbered(row.source_paragraphs)), None)
        entry = next((item for item in toc() if item["slug"] == row.toc_slug), None)
        # DB 조회는 시간 제한 밖에서 한다 — 진행 중인 DB 호출을 취소하면 요청 세션이 망가질 수 있다
        window = jeol_window(await self.repo.sections(VOLUME), entry, toc()) if entry else None
        if first is None or entry is None or window is None:
            _START_CHUNKS[key] = None
            return None
        lo, hi, _ = window
        try:
            # [가정] 장 구간 첫 청크(lo)는 원문에 있다 — read_chunks 는 시작 번호를 돌려주지 않아 lo 를 기준으로 센다
            texts = await asyncio.wait_for(self.chunks(lo, hi), START_CHUNK_TIMEOUT)
        except TimeoutError:
            # 원문 저장소 오류는 read_chunks 가 남기지만 시간 초과는 조용하다 — 글마다 다시 묻기 간격에 한 번만 남는다
            logger.warning("ai_daily start chunk lookup timed out (content=%s, %.1fs)", row.id, START_CHUNK_TIMEOUT)
            _START_RETRY_AT[key] = monotonic() + START_CHUNK_RETRY_AFTER
            return None
        except DomainError:
            _START_RETRY_AT[key] = monotonic() + START_CHUNK_RETRY_AFTER
            return None
        found = start_chunk(texts, entry["jeol_no"], entry["jeol_title"], first)
        _START_CHUNKS[key] = None if found is None else lo + found
        return _START_CHUNKS[key]

    def toc_items(self) -> list[AiDailyTocItem]:
        return [AiDailyTocItem.model_validate(row) for row in toc()]

    async def preview(self, slug: str, start: int, end: int) -> AiDailyPreview:
        entry, paragraphs = await self.source(slug, start, end)
        return AiDailyPreview(
            slug=slug,
            location_label=location_label(entry, start, end),
            paragraph_from=start,
            paragraph_to=end,
            paragraphs=paragraphs,
        )

    async def prompt(self, slug: str, start: int, end: int) -> AiDailyPrompt:
        entry, paragraphs = await self.source(slug, start, end)
        label = location_label(entry, start, end)
        return AiDailyPrompt(
            slug=slug,
            location_label=label,
            paragraph_from=start,
            paragraph_to=end,
            prompt=external_prompt(label, paragraphs, start),
        )

    # --- 생성 ---

    def spawn(self, content_id: uuid.UUID, version: int) -> None:
        task = asyncio.create_task(self.run_generation(content_id, version))
        _JOBS.add(task)
        task.add_done_callback(_JOBS.discard)

    def spawn_batch(self, jobs: list[tuple[uuid.UUID, int]]) -> None:
        task = asyncio.create_task(self.run_batch(jobs))
        _JOBS.add(task)
        task.add_done_callback(_JOBS.discard)

    async def run_batch(self, jobs: list[tuple[uuid.UUID, int]]) -> None:
        """한 건씩 차례로 만든다 — 모델 호출 한도(분당 요청)를 한꺼번에 넘지 않으려는 것."""
        for content_id, version in jobs:
            await self.run_generation(content_id, version)

    async def call_model(self, prompt: str, model: str) -> str:
        """일시 오류만 지수 간격으로 재시도한다. 형식 오류·권한 오류는 바로 실패."""
        attempt = 0
        while True:
            try:
                return await self.generate(
                    prompt,
                    system_instruction=SYSTEM,
                    model=model,
                    response_schema=SCHEMA,
                    timeout_seconds=settings.hoondok_ai_daily_timeout_seconds,
                )
            except Exception as exc:
                if attempt >= len(self.retry_delays) or not is_transient(exc):
                    raise
                logger.warning("ai_daily generate retry %s: %s", attempt + 1, type(exc).__name__)
                await asyncio.sleep(self.retry_delays[attempt])
                attempt += 1

    async def run_generation(self, content_id: uuid.UUID, version: int) -> None:
        """백그라운드 생성. 요청 세션과 따로 새 세션을 열고, 모델을 기다리는 동안은 세션을 잡지 않는다."""
        try:
            async with self.session_factory() as session:
                row = await AiDailyRepository(session).get(content_id)
                if row is None or row.version != version or row.status != "generating":
                    return
                prompt = build_prompt(row.location_label, row.source_paragraphs)
                model, source = row.model, list(row.source_paragraphs)
            started = perf_counter()
            draft: AiDailyDraft | None = None
            error: str | None = None
            try:
                draft = AiDailyDraft.model_validate_json(await self.call_model(prompt, model))
            except Exception as exc:
                logger.warning("ai_daily generate failed: %s", type(exc).__name__)
                error = failure_message(exc)
            elapsed = round(perf_counter() - started, 1)
            async with self.session_factory() as session:
                repo = AiDailyRepository(session)
                row = await repo.get(content_id, lock=True)
                if row is None or row.version != version or row.status != "generating":
                    return  # 그사이 다시 생성·삭제됐다
                row.generation_seconds = elapsed
                row.updated_at = utcnow()
                if draft is not None:
                    row.draft = draft.model_dump()
                    row.quote_ok = quote_matches(draft.key_sentence, source)
                    row.status, row.error_message, row.generated_at = "ready", None, utcnow()
                else:
                    row.status, row.error_message = "failed", error
                await repo.save(row)
                await repo.commit()
        except Exception:
            # 여기서 못 쓰면 행이 generating 으로 남는다 — 관리자가 "다시 생성"으로 복구한다.
            logger.exception("ai_daily generation job crashed")

    async def audit(self, row: AiDailyContent, audit, actor, action: str, **changes) -> None:
        """감사 기록이 세션을 커밋한다 — 이 뒤에야 백그라운드 작업이 행을 볼 수 있다."""
        await audit.log_audit(
            admin_user_id=actor,
            action=f"ai_daily.{action}",
            target_table=TARGET_TABLE,
            target_id=row.id,
            changes={"version": row.version, "status": row.status, **changes},
        )

    async def create(self, slug: str, start: int, end: int, audit, actor) -> AiDailyResponse:
        entry, paragraphs = await self.source(slug, start, end)
        row = AiDailyContent(
            volume=VOLUME,
            toc_slug=slug,
            location_label=location_label(entry, start, end),
            paragraph_from=start,
            paragraph_to=end,
            source_paragraphs=paragraphs,
            model=settings.hoondok_ai_daily_model,
            created_by=actor,
            generation_started_at=utcnow(),
        )
        await self.repo.save(row)
        await self.audit(row, audit, actor, "create", slug=slug, paragraph_from=start, paragraph_to=end)
        self.start_job(row.id, row.version)
        return to_response(row)

    async def sources(self, items: list[AiDailyCreate]) -> list[tuple[dict, list[str]]]:
        """여러 범위를 모두 뽑는다. 하나라도 틀리면 몇 번째인지 알려 주고 멈춘다."""
        result = []
        sections = await self.repo.sections(VOLUME) if items else None
        for index, item in enumerate(items):
            try:
                result.append(await self.source(item.slug, item.paragraph_from, item.paragraph_to, sections))
            except DomainError as exc:
                raise numbered_error(index, exc) from None
        return result

    async def create_batch(self, items: list[AiDailyCreate], audit, actor) -> list[AiDailyResponse]:
        """모두 검사한 뒤에만 만든다(전부 아니면 하나도 안 만든다). 생성은 한 작업이 차례로 돈다."""
        rows = []
        for item, (entry, paragraphs) in zip(items, await self.sources(items), strict=True):
            row = AiDailyContent(
                volume=VOLUME,
                toc_slug=item.slug,
                location_label=location_label(entry, item.paragraph_from, item.paragraph_to),
                paragraph_from=item.paragraph_from,
                paragraph_to=item.paragraph_to,
                source_paragraphs=paragraphs,
                model=settings.hoondok_ai_daily_model,
                created_by=actor,
                generation_started_at=utcnow(),
            )
            await self.repo.save(row)
            rows.append(row)
        for row in rows:
            await self.audit(
                row,
                audit,
                actor,
                "create",
                slug=row.toc_slug,
                paragraph_from=row.paragraph_from,
                paragraph_to=row.paragraph_to,
                batch=len(rows),
            )
        self.start_batch([(row.id, row.version) for row in rows])
        return [to_response(row) for row in rows]

    async def prompt_batch(self, items: list[AiDailyCreate]) -> AiDailyPromptBatch:
        previews = [
            AiDailyPreview(
                slug=item.slug,
                location_label=location_label(entry, item.paragraph_from, item.paragraph_to),
                paragraph_from=item.paragraph_from,
                paragraph_to=item.paragraph_to,
                paragraphs=paragraphs,
            )
            for item, (entry, paragraphs) in zip(items, await self.sources(items), strict=True)
        ]
        ranges = [(p.location_label, p.paragraphs, p.paragraph_from) for p in previews]
        return AiDailyPromptBatch(items=previews, prompt=external_batch_prompt(ranges))

    async def check_external_batch(self, items: list[AiDailyCreate], raw: str, strict: bool) -> AiDailyBatchCheck:
        """배열을 원소마다 따로 검사한다. 통과한 것만 preview 를 채운다. 저장하지 않는다."""
        data = parse_external_batch(raw, len(items), strict)
        results = []
        sections = await self.repo.sections(VOLUME) if items else None
        for index, (item, value) in enumerate(zip(items, data, strict=True)):
            try:
                draft = validate_draft(value, strict)
                entry, paragraphs = await self.source(item.slug, item.paragraph_from, item.paragraph_to, sections)
            except DomainError as exc:
                if exc.status_code >= 500:
                    raise
                results.append(AiDailyBatchCheckItem(index=index, ok=False, error=str(exc.detail)))
                continue
            preview = AiDailyImportPreview(
                slug=item.slug,
                location_label=location_label(entry, item.paragraph_from, item.paragraph_to),
                paragraph_from=item.paragraph_from,
                paragraph_to=item.paragraph_to,
                source_paragraphs=paragraphs,
                draft=draft,
                quote_ok=quote_matches(draft.key_sentence, paragraphs),
                warnings=draft_warnings(draft),
            )
            results.append(AiDailyBatchCheckItem(index=index, ok=True, preview=preview))
        return AiDailyBatchCheck(items=results)

    async def import_external_batch(self, items: list[AiDailyImport], audit, actor) -> list[AiDailyResponse]:
        """검사를 통과한 항목만 받는다. 원문은 서버가 다시 뽑고, 하나라도 못 뽑으면 아무것도 저장하지 않는다."""
        sources = await self.sources(list(items))
        rows = [
            self.external_row(item, entry, paragraphs, actor)
            for item, (entry, paragraphs) in zip(items, sources, strict=True)
        ]
        for row in rows:
            await self.repo.save(row)
        for row, item in zip(rows, items, strict=True):
            await self.audit(
                row,
                audit,
                actor,
                "import",
                slug=row.toc_slug,
                paragraph_from=row.paragraph_from,
                paragraph_to=row.paragraph_to,
                source=item.source_label,
                quote_ok=row.quote_ok,
                batch=len(rows),
            )
        return [to_response(row) for row in rows]

    def external_row(self, item: AiDailyImport, entry: dict, paragraphs: list[str], actor) -> AiDailyContent:
        return AiDailyContent(
            volume=VOLUME,
            toc_slug=item.slug,
            location_label=location_label(entry, item.paragraph_from, item.paragraph_to),
            paragraph_from=item.paragraph_from,
            paragraph_to=item.paragraph_to,
            source_paragraphs=paragraphs,
            model=f"{EXTERNAL_PREFIX}{item.source_label}",
            status="ready",
            draft=item.draft.model_dump(),
            quote_ok=quote_matches(item.draft.key_sentence, paragraphs),
            generated_at=utcnow(),
            created_by=actor,
        )

    async def check_external(self, slug: str, start: int, end: int, raw: str, strict: bool) -> AiDailyImportPreview:
        """외부 AI 결과를 검증해 검토용으로 돌려준다. 행·감사 기록을 만들지 않는다."""
        draft = parse_external(raw, strict)
        entry, paragraphs = await self.source(slug, start, end)
        return AiDailyImportPreview(
            slug=slug,
            location_label=location_label(entry, start, end),
            paragraph_from=start,
            paragraph_to=end,
            source_paragraphs=paragraphs,
            draft=draft,
            quote_ok=quote_matches(draft.key_sentence, paragraphs),
            warnings=draft_warnings(draft),
        )

    async def import_external(
        self, slug: str, start: int, end: int, draft: AiDailyDraft, source_label: str, audit, actor
    ) -> AiDailyResponse:
        """검토를 마친 외부 AI 결과를 `ready` 행으로 저장한다. 원문·인용 검사는 클라이언트 값이 아니라 서버가 다시 한다."""
        entry, paragraphs = await self.source(slug, start, end)
        item = AiDailyImport.model_validate(
            {"slug": slug, "from": start, "to": end, "draft": draft, "source_label": source_label}
        )
        row = self.external_row(item, entry, paragraphs, actor)
        await self.repo.save(row)
        await self.audit(
            row,
            audit,
            actor,
            "import",
            slug=slug,
            paragraph_from=start,
            paragraph_to=end,
            source=source_label,
            quote_ok=row.quote_ok,
        )
        return to_response(row)

    async def regenerate(self, content_id: uuid.UUID, audit, actor) -> AiDailyResponse:
        """원문 스냅숏 그대로 다시 만든다. 생성 중으로 남은 행(서버 재시작 등)도 이것으로 복구한다."""
        row = await self.get(content_id, lock=True)
        if await self.on_air(row):
            raise ConflictError(ON_AIR)
        now = utcnow()
        row.status, row.error_message = "generating", None
        row.draft, row.quote_ok = None, False
        row.model = settings.hoondok_ai_daily_model
        row.generation_started_at, row.generated_at, row.generation_seconds = now, None, None
        row.version += 1
        row.updated_at = now
        await self.repo.save(row)
        await self.audit(row, audit, actor, "regenerate")
        self.start_job(row.id, row.version)
        return await self.response(row)

    # --- 조회·편집 ---

    async def get(self, content_id: uuid.UUID, lock: bool = False) -> AiDailyContent:
        row = await self.repo.get(content_id, lock=lock)
        if row is None:
            raise NotFoundError("AI 훈독 콘텐츠를 찾을 수 없어요")
        return row

    async def items(self) -> list[AiDailyResponse]:
        stats = await self.repo.air_stats(today_kst())
        return [to_response(row, stats=stats.get(row.id)) for row in await self.repo.all()]

    async def detail(self, content_id: uuid.UUID) -> AiDailyResponse:
        return await self.response(await self.get(content_id))

    async def response(self, row: AiDailyContent) -> AiDailyResponse:
        stats = await self.repo.air_stats(today_kst(), [row.id])
        return to_response(row, await self.repo.images(row.id), stats.get(row.id))

    async def on_air(self, row: AiDailyContent) -> bool:
        """오늘이나 앞으로 편성된 날이 있으면 사용자에게 나가는 중(또는 나갈 예정)인 글이다."""
        today = today_kst()
        return any(s.day >= today for s in await self.repo.schedule_of(row.id))

    def check_ready(self, row: AiDailyContent) -> AiDailyDraft:
        if row.status == "generating":
            raise ConflictError("생성 중이에요. 끝난 뒤 다시 시도해 주세요")
        if row.status != "ready" or not row.draft:
            raise ConflictError("생성에 실패한 콘텐츠예요. 다시 생성해 주세요")
        return AiDailyDraft.model_validate(row.draft)

    async def update(self, content_id: uuid.UUID, version: int, draft: AiDailyDraft, audit, actor) -> AiDailyResponse:
        row = await self.get(content_id, lock=True)
        self.check_ready(row)
        if row.version != version:
            raise ConflictError("다른 곳에서 먼저 바뀌었어요. 새로 불러온 뒤 다시 고쳐 주세요")
        quote_ok = quote_matches(draft.key_sentence, row.source_paragraphs)
        if not quote_ok and await self.on_air(row):
            # 편성된 글은 원문과 다른 인용으로 바꾸지 않는다 [가정]
            raise DomainError(status_code=400, detail=QUOTE_MISMATCH)
        row.draft, row.quote_ok = draft.model_dump(), quote_ok
        row.version += 1
        row.updated_at = utcnow()
        await self.repo.save(row)
        await self.audit(row, audit, actor, "update", quote_ok=quote_ok)
        return await self.response(row)

    async def has_right(self) -> bool:
        """원문 요약과 같은 권리 기준 — 허용 상태이고 전문 공개 범위."""
        right = await self.repo.right_for(VOLUME)
        return bool(right and right.allows_full_text)

    async def delete(self, content_id: uuid.UUID, audit, actor) -> None:
        """오늘·앞으로 편성된 글은 지우지 않는다. 지난 편성 기록만 있으면 그 기록과 함께 지운다 [가정]"""
        row = await self.get(content_id, lock=True)
        schedule = await self.repo.schedule_of(row.id)
        if any(s.day >= today_kst() for s in schedule):
            raise ConflictError(ON_AIR)
        await self.repo.delete_schedule([s.day for s in schedule])
        # DB FK 도 CASCADE 지만 파일은 따로 지워야 하고, SQLite 테스트는 FK 를 강제하지 않아 행도 직접 지운다.
        images = await self.repo.images(row.id)
        for image in images:
            await self.repo.delete_image(image)
        await self.repo.delete(row)
        await self.audit(row, audit, actor, "delete", images=len(images), past_days=len(schedule))
        for image in images:
            (self.media_dir / image.filename).unlink(missing_ok=True)

    async def today(self) -> AiDailyToday | None:
        """오늘(KST) 편성된 1건. 없으면 None. 권리가 빠지면 편성은 두고 숨긴다."""
        today = today_kst()
        row = await self.repo.visible_on(today, VOLUME)
        if row is None:
            return None
        right = await self.repo.right_for(VOLUME)
        prev_range, next_range = neighbor_ranges(
            await self.repo.ready_ranges(row.volume, row.toc_slug), row.paragraph_from, row.paragraph_to
        )
        return AiDailyToday(
            id=row.id,
            open_date=today,
            location_label=row.location_label,
            paragraph_from=row.paragraph_from,
            paragraph_to=row.paragraph_to,
            paragraph_count=self.entry(row.toc_slug)["paragraph_count"],
            volume=row.volume,
            prev_range=prev_range,
            next_range=next_range,
            source_paragraphs=row.source_paragraphs,
            content=AiDailyDraft.model_validate(row.draft),
            images=[to_image(image, False) for image in await self.repo.images(row.id)],
            topic=(await self.repo.schedule_topics([today])).get(today),
            work_title=right.work_title if right else None,
            start_chunk_index=await self.start_chunk_index(row),
        )

    # --- 편성표 ---

    async def schedule(self, start: date, end: date) -> list[AiDailyScheduleDay]:
        if end < start:
            raise InvalidError("끝 날짜가 시작 날짜보다 앞이에요")
        if (end - start).days + 1 > MAX_SCHEDULE_SPAN:
            raise InvalidError(f"한 번에 {MAX_SCHEDULE_SPAN}일까지 볼 수 있어요")
        return [
            AiDailyScheduleDay(day=slot.day, content=to_schedule_content(row), topic=slot.topic)
            for slot, row in await self.repo.schedule_between(start, end)
        ]

    def check_days(self, days: list[date]) -> list[date]:
        days = sorted(set(days))
        if days[0] < today_kst():
            raise ConflictError("지난 날짜의 편성은 바꿀 수 없어요")
        return days

    async def set_schedule(self, days: list[date], content_id: uuid.UUID, audit, actor) -> list[AiDailyScheduleDay]:
        """같은 콘텐츠를 여러 날에 둔다. 다른 콘텐츠가 있던 날은 바꾼다. 조건은 옛 공개와 같다."""
        days = self.check_days(days)
        row = await self.get(content_id, lock=True)
        draft = self.check_ready(row)
        if not quote_matches(draft.key_sentence, row.source_paragraphs):
            raise DomainError(status_code=400, detail=QUOTE_MISMATCH)
        if not await self.has_right():
            raise DomainError(status_code=403, detail=NO_RIGHT)
        existing = {slot.day: slot for slot in await self.repo.schedule_days(days)}
        replaced = {d.isoformat(): str(slot.content_id) for d, slot in existing.items() if slot.content_id != row.id}
        now = utcnow()
        changed = []
        for day in days:
            slot = existing.get(day)
            if slot is None:
                changed.append(AiDailySchedule(day=day, content_id=row.id, created_at=now, updated_at=now))
            elif slot.content_id != row.id:
                slot.content_id, slot.updated_at = row.id, now
                changed.append(slot)
        await self.repo.save_schedule(changed)
        await self.audit(row, audit, actor, "schedule", days=[d.isoformat() for d in days], replaced=replaced)
        content = to_schedule_content(row)
        # 글을 바꿔도 그날 주제는 그대로 둔다 — 주제는 날짜에 붙은 편성 값이다
        topics = {d: slot.topic for d, slot in existing.items()}
        return [AiDailyScheduleDay(day=day, content=content, topic=topics.get(day)) for day in days]

    async def set_schedule_topic(self, days: list[date], topic: str | None, audit, actor) -> list[AiDailyScheduleDay]:
        """API-HD-139 편성된 날들의 주제를 정하거나 비운다. 지난 날은 409, 편성 안 된 날이 섞이면 409 로 아무것도 바꾸지 않는다."""
        days = self.check_days(days)
        slots = {slot.day: slot for slot in await self.repo.schedule_days(days)}
        if len(slots) != len(days):
            raise ConflictError(TOPIC_NEEDS_SCHEDULE)
        now = utcnow()
        changed = [slot for slot in slots.values() if slot.topic != topic]
        for slot in changed:
            slot.topic, slot.updated_at = topic, now
        await self.repo.save_schedule(changed)
        by_content: dict[uuid.UUID, list[str]] = {}
        for slot in changed:
            by_content.setdefault(slot.content_id, []).append(slot.day.isoformat())
        contents = {cid: await self.get(cid) for cid in {slot.content_id for slot in slots.values()}}
        for cid, changed_days in by_content.items():
            await self.audit(contents[cid], audit, actor, "schedule_topic", days=sorted(changed_days), topic=topic)
        return [
            AiDailyScheduleDay(day=day, content=to_schedule_content(contents[slots[day].content_id]), topic=topic)
            for day in days
        ]

    async def clear_schedule(self, days: list[date], audit, actor) -> None:
        """편성을 뺀다. 감사 기록은 빠진 콘텐츠마다 남긴다."""
        days = self.check_days(days)
        slots = await self.repo.schedule_days(days)
        if not slots:
            return
        await self.repo.delete_schedule([slot.day for slot in slots])
        cleared: dict[uuid.UUID, list[str]] = {}
        for slot in slots:
            cleared.setdefault(slot.content_id, []).append(slot.day.isoformat())
        for cid, removed in cleared.items():
            await self.audit(await self.get(cid), audit, actor, "unschedule", days=sorted(removed))

    async def fill_suggestions(self, count: int) -> list[AiDailyScheduleDay]:
        """오늘부터 count 일 중 빈 날에 넣을 후보. 저장하지 않는다.
        한 번도 편성되지 않은 글(먼저 만든 순) → 마지막 편성일이 오래된 글 순. 후보가 모자랄 때만 같은 글을 다시 쓴다."""
        today = today_kst()
        days = [today + timedelta(days=i) for i in range(count)]
        taken = {slot.day for slot, _ in await self.repo.schedule_between(days[0], days[-1])}
        empty = [day for day in days if day not in taken]
        if not empty or not await self.has_right():
            return []
        stats = await self.repo.air_stats(today)
        candidates = [
            row
            for row in await self.repo.ready()
            if row.draft and quote_matches(AiDailyDraft.model_validate(row.draft).key_sentence, row.source_paragraphs)
        ]
        # 정렬은 안정적이다 — 같은 날짜끼리는 만든 순서를 지킨다
        never = [row for row in candidates if row.id not in stats]
        aired = sorted((row for row in candidates if row.id in stats), key=lambda row: stats[row.id][3] or today)
        ordered = never + aired
        if not ordered:
            return []
        return [
            AiDailyScheduleDay(day=day, content=to_schedule_content(ordered[i % len(ordered)]))
            for i, day in enumerate(empty)
        ]

    # --- 그림 ---
    # 그림 작업은 글 버전(version)을 올리지 않는다 — 글을 고치던 다른 화면의 저장을 막지 않으려는 것 [가정]

    async def image_prompt(
        self,
        content_id: uuid.UUID,
        kind: str,
        style: str,
        people: str,
        heaven_parent: str,
        ratio: str,
        text_in_image: str,
    ) -> AiDailyImagePrompt:
        row = await self.get(content_id)
        draft = self.check_ready(row)
        if draft.image_prompt:
            # 글을 쓴 AI의 장면 묘사가 있으면 선택 칸과 상관없이 고정 문장 사이에 넣는다(일상 장면·적용 자리)
            prompt, placement, from_draft = draft_image_prompt(draft.image_prompt), DEFAULT_PLACEMENT["scene"], True
        else:
            prompt, placement = image_prompt(
                draft, row.location_label, kind, style, people, heaven_parent, ratio, text_in_image
            )
            from_draft = False
        return AiDailyImagePrompt.model_validate(
            {
                "kind": kind,
                "style": style,
                "people": people,
                "heaven_parent": heaven_parent,
                "ratio": ratio,
                "text_in_image": text_in_image,
                "placement": placement,
                "prompt": prompt,
                "from_draft": from_draft,
            }
        )

    async def find_image(self, row: AiDailyContent, image_id: uuid.UUID) -> tuple[AiDailyImage, list[AiDailyImage]]:
        images = await self.repo.images(row.id)
        image = next((i for i in images if i.id == image_id), None)
        if image is None:
            raise NotFoundError(IMAGE_NOT_FOUND)
        return image, images

    async def renumber(self, images: list[AiDailyImage], moved: AiDailyImage | None = None, index: int = 0) -> None:
        """자리마다 0부터 빈틈 없이 다시 매긴다. moved 는 제 자리의 index 번째로 끼운다."""
        for placement in {i.placement for i in images}:
            group = sorted(
                (i for i in images if i.placement == placement and i is not moved),
                key=lambda i: (i.sort_order, i.created_at),
            )
            if moved is not None and moved.placement == placement:
                group.insert(min(index, len(group)), moved)
            for order, image in enumerate(group):
                if image.sort_order != order:
                    image.sort_order = order
                    await self.repo.save_image(image)

    async def upload_image(
        self,
        content_id: uuid.UUID,
        blob: bytes,
        kind: str,
        placement: str | None,
        caption: str | None,
        audit,
        actor,
    ) -> AiDailyResponse:
        # 콘텐츠 행을 잠가 동시 업로드가 함께 4장 한도를 넘지 않게 한다.
        row = await self.get(content_id, lock=True)
        images = await self.repo.images(row.id)
        if len(images) >= MAX_IMAGES:
            raise ConflictError(f"그림은 콘텐츠당 {MAX_IMAGES}장까지예요. 하나를 지운 뒤 올려 주세요")
        mime, extension, width, height = read_image(blob)
        placement = placement or DEFAULT_PLACEMENT[kind]
        image = AiDailyImage(
            content_id=row.id,
            filename="",
            mime_type=mime,
            width=width,
            height=height,
            placement=placement,
            sort_order=sum(1 for i in images if i.placement == placement),
            caption=(caption or "").strip() or None,
            kind=kind,
        )
        image.filename = f"{image.id}.{extension}"
        self.media_dir.mkdir(parents=True, exist_ok=True)
        path = self.media_dir / image.filename
        try:
            path.write_bytes(blob)
            await self.repo.save_image(image)
            await self.audit(row, audit, actor, "image_upload", image_id=str(image.id), placement=placement)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        return await self.response(row)

    async def update_image(
        self, content_id: uuid.UUID, image_id: uuid.UUID, data: AiDailyImageUpdate, audit, actor
    ) -> AiDailyResponse:
        row = await self.get(content_id, lock=True)
        image, images = await self.find_image(row, image_id)
        fields = data.model_fields_set
        index = image.sort_order
        if data.placement is not None and data.placement != image.placement:
            image.placement = data.placement
            index = MAX_IMAGES  # 다른 자리로 옮기면 순서를 따로 주지 않는 한 그 자리 맨 끝
        if data.sort_order is not None:
            index = data.sort_order
        if "caption" in fields:
            image.caption = (data.caption or "").strip() or None
        await self.repo.save_image(image)
        await self.renumber(images, image, index)
        changes = data.model_dump(include=fields)
        await self.audit(row, audit, actor, "image_update", image_id=str(image.id), **changes)
        return await self.response(row)

    async def delete_image(self, content_id: uuid.UUID, image_id: uuid.UUID, audit, actor) -> AiDailyResponse:
        row = await self.get(content_id, lock=True)
        image, images = await self.find_image(row, image_id)
        await self.repo.delete_image(image)
        await self.renumber([i for i in images if i is not image])
        await self.audit(row, audit, actor, "image_delete", image_id=str(image.id))
        # 감사 기록이 커밋한 뒤 파일을 지운다 — 커밋이 실패하면 레코드와 파일이 함께 남는다.
        (self.media_dir / image.filename).unlink(missing_ok=True)
        return await self.response(row)

    async def image_file(self, content_id: uuid.UUID, image_id: uuid.UUID, admin: bool = False) -> tuple[Path, str]:
        """공개 요청은 오늘(KST)이나 그 전에 편성된 콘텐츠의 그림만 준다. 권리가 빠져도 숨긴다 [가정]"""
        row = await self.repo.get(content_id)
        if row is None:
            raise NotFoundError(IMAGE_NOT_FOUND)
        if not admin:
            today = today_kst()
            opened = any(s.day <= today for s in await self.repo.schedule_of(row.id))
            if not opened or not await self.has_right():
                raise NotFoundError(IMAGE_NOT_FOUND)
        image, _ = await self.find_image(row, image_id)
        path = self.media_dir / image.filename
        if not path.is_file():
            raise NotFoundError(IMAGE_NOT_FOUND)
        return path, image.mime_type
