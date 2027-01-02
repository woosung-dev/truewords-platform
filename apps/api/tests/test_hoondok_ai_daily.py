"""관리자 AI 훈독 콘텐츠 — 원문 절 추출, 생성 상태 전이, 인용 검증, 편성표.

원문은 합성 문장이다(실제 경전 본문을 저장소에 두지 않는다). 절 제목만 공개 목차(cheonseong-toc.json)를 따른다.
"""

import asyncio
import json
import uuid
from datetime import date, datetime, timedelta

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.common.clock import KST, today_kst
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin, require_admin_gate
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.ai_daily_models import AiDailyContent, AiDailySchedule
from app.modules.hoondok.content_admin import ai_daily_service
from app.modules.hoondok.content_admin.ai_daily_prompt import (
    EXTERNAL_SYSTEM,
    PRAYER_CLOSING,
    SCHEMA,
    SYSTEM,
    build_prompt,
)
from app.modules.hoondok.content_admin.ai_daily_repository import AiDailyRepository
from app.modules.hoondok.content_admin.ai_daily_router import service
from app.modules.hoondok.content_admin.ai_daily_service import EXTRACT_FAILED, AiDailyService
from app.modules.hoondok.content_admin.ai_daily_text import (
    chapter_range,
    extract_jeol,
    heading_pattern,
    quote_matches,
    start_chunk,
)
from app.modules.hoondok.content_admin.evidence_text import evidence_paragraphs, join_chunks
from app.modules.hoondok.models import ContentRight, VolumeSection
from app.modules.qdrant import QdrantPoint

SLUG = "cheon-01-01-03"  # 제1편 하나님 · 제1장 하나님의 존재와 속성 · 3절 말씀이신 하나님 (다음 절: 4절 하나님의 속성)
P1 = "1 첫째 말씀은 하늘이 빛이라는 것입니다. 빛은 어둠을 밝힙니다. (1-1, 1960.1.1)"
P2 = "2 둘째 말씀은 빛을 나누라는 것입니다. (1-2, 1960.1.2)"
SUBTITLE = "가운데 소제목"
P3 = "3 셋째 말씀은 ‘함께 걷자’는 것입니다. (1-3, 1960.1.3)"
# 두 청크가 겹친다. 둘째 청크는 절 제목 줄 중간("…하나님")부터 시작해 제목 전체가 없다.
CHUNK_A = f"2절 앞 절 제목\n1 앞 절 말씀입니다. (9-9, 1959.9.9)\n3절 말씀이신 하나님\n{P1}\n2 둘째 말씀은 빛을"
CHUNK_B = f"하나님\n{P1}\n{P2}\n{SUBTITLE}\n{P3}\n4 넷째 말씀입니다. (1-4, 1960.1.4)\n4절 하나님의 속성\n1 다음 절 말씀입니다. (2-1, 1961.1.1)\n"


def draft(key_sentence="빛은 어둠을 밝힙니다.", **over):
    data = {
        "title": "빛이신 하늘",
        "opening": "오늘은 빛을 생각해요.",
        "key_sentence": key_sentence,
        "key_paragraph": 1,
        "discover_explanation": "하늘은 어둠을 밝히는 빛이라고 말해요.",
        "discover_question": "하늘부모님은 어떤 빛인가요?",
        "discover_options": ["따뜻한 빛", "길을 비추는 빛", "함께하는 빛"],
        "apply_explanation": "오늘 한 사람에게 빛이 되어 봐요.",
        "apply_missions": ["안부 전화하기", "감사 한 줄 쓰기", "웃으며 인사하기"],
        "prayer": "하늘부모님, 오늘 빛을 나누게 해 주세요.",
        "grounds": [1, 2],
    }
    data.update(over)
    return data


# --- 순수 함수 ---


def test_join_first_keeps_each_paragraph_once():
    """청크마다 절 제목에서 자른 뒤 합치면 겹침 제거가 깨져 말씀 1이 두 번 나온다(3절 실측 회귀)."""
    pattern = heading_pattern(3, "말씀이신 하나님")
    per_chunk = [t[m.end() :] if (m := pattern.search(t)) else t for t in [CHUNK_A, CHUNK_B]]
    naive = evidence_paragraphs([join_chunks(per_chunk).split("4절")[0] + "\n999 끝"], 1, 3) or []
    assert [p for p in naive if p.startswith("1 ")] == [P1, P1]  # 옛 방식의 결함 재현

    paragraphs = extract_jeol([CHUNK_A, CHUNK_B], 3, "말씀이신 하나님", (4, "하나님의 속성"), 1, 3)
    assert paragraphs == [P1, P2, SUBTITLE, P3]


def test_extract_fails_when_heading_missing_or_range_incomplete():
    assert extract_jeol([CHUNK_B], 3, "말씀이신 하나님", (4, "하나님의 속성"), 1, 3) is None
    # 절 끝을 넘는 범위(말씀 5는 없다)는 다음 절로 넘어가지 않고 실패한다
    assert extract_jeol([CHUNK_A, CHUNK_B], 3, "말씀이신 하나님", (4, "하나님의 속성"), 1, 5) is None


def test_subtitle_is_shown_but_not_sent_or_quoted():
    paragraphs = [P1, P2, SUBTITLE, P3]
    prompt = build_prompt("천성경 위치", paragraphs)
    assert SUBTITLE not in prompt
    assert prompt == f"천성경 위치\n\n[원문]\n{P1}\n\n{P2}\n\n{P3}"
    assert not quote_matches(SUBTITLE, paragraphs)


def test_quote_check_normalizes_space_and_quotes_only():
    paragraphs = [P1, P2, SUBTITLE, P3]
    assert quote_matches("빛은  어둠을\n밝힙니다.", paragraphs)
    assert quote_matches("셋째 말씀은 '함께 걷자'는 것입니다.", paragraphs)  # 곧은 따옴표도 같다
    assert not quote_matches("빛은 어둠을 밝혀요.", paragraphs)
    assert not quote_matches("  ", paragraphs)


def test_prompt_constants_match_experiment():
    assert SYSTEM.startswith("당신은 가정연합 성도가 하루 7분 '훈독'을")
    assert SCHEMA["required"][-1] == "grounds"
    assert len(SCHEMA["properties"]) == 11


# --- 저장·HTTP 흐름 ---


class FakeSource:
    """Qdrant scroll 대역 — chunk_index 범위 필터만 해석한다."""

    def __init__(self, chunks):
        self.chunks = chunks

    async def scroll(self, collection_name, *, scroll_filter, **_):
        rng = next(c["range"] for c in scroll_filter["must"] if "range" in c)
        points = [
            QdrantPoint(id=i, score=0, payload={"chunk_index": i, "text": t})
            for i, t in enumerate(self.chunks)
            if rng["gte"] <= i <= rng["lte"]
        ]
        return points, None


class FakeModel:
    def __init__(self, *outcomes):
        self.outcomes = list(outcomes)
        self.calls = []

    async def __call__(self, prompt, **kwargs):
        self.calls.append((prompt, kwargs))
        outcome = self.outcomes.pop(0) if len(self.outcomes) > 1 else self.outcomes[0]
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


class ApiError(Exception):
    def __init__(self, code):
        super().__init__(code)
        self.code = code


@pytest.fixture
async def factory(tmp_path):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/ai_daily.db")
    async with engine.begin() as connection:
        await connection.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[name]
                for name in (
                    "content_rights",
                    "volume_sections",
                    "hoondok_ai_daily_contents",
                    "hoondok_ai_daily_images",
                    "hoondok_ai_daily_schedule",
                    "admin_audit_logs",
                )
            ],
        )
    sessions = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with sessions() as session:
        session.add(ContentRight(work_title="천성경", volume="천성경.pdf", status="allowed", scope_full_text=True))
        session.add_all(
            [
                VolumeSection(
                    volume="천성경.pdf", position=1, level=1, title="하나님", start_chunk_index=0, end_chunk_index=9
                ),
                VolumeSection(
                    volume="천성경.pdf",
                    position=2,
                    level=2,
                    title="하나님의 존재와 속성",
                    start_chunk_index=0,
                    end_chunk_index=1,
                ),
            ]
        )
        await session.commit()
    yield sessions
    await engine.dispose()


@pytest.fixture
async def api(factory, tmp_path, admin_cookies):
    """관리자 인증을 통과시킨 클라이언트와 서비스. 생성 작업은 바로 띄우지 않고 jobs 에 모은다."""
    model = FakeModel(json.dumps(draft(), ensure_ascii=False))
    jobs: list[tuple[uuid.UUID, int]] = []
    async with factory() as session:
        svc = AiDailyService(
            AiDailyRepository(session),
            FakeSource([CHUNK_A, CHUNK_B]),
            generate=model,
            session_factory=factory,
            start_job=lambda cid, ver: jobs.append((cid, ver)),
            start_batch=jobs.extend,
            retry_delays=(0, 0, 0),
            media_dir=tmp_path / "media",
        )
        app.dependency_overrides[service] = lambda: svc
        app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.UUID(int=1)}
        app.dependency_overrides[require_admin_gate] = lambda: {}
        app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
                headers={"X-Requested-With": "XMLHttpRequest"},
                cookies=admin_cookies,
            ) as client:
                yield client, svc, model, jobs, session
        finally:
            for dep in (service, get_current_admin, require_admin_gate, get_admin_service):
                app.dependency_overrides.pop(dep, None)


async def created(client, svc, jobs, run=True):
    result = await client.post("/admin/hoondok/ai-daily", json={"slug": SLUG, "from": 1, "to": 3})
    assert result.status_code == 202, result.text
    item = result.json()
    assert item["status"] == "generating"
    if run:
        await svc.run_generation(*jobs[-1])
    return item["id"]


async def test_generate_edit_publish_lifecycle(api):
    client, svc, model, jobs, _ = api
    toc = (await client.get("/admin/hoondok/ai-daily/toc")).json()
    assert next(r for r in toc if r["slug"] == SLUG)["paragraph_count"] == 17
    preview = (await client.get("/admin/hoondok/ai-daily/preview", params={"slug": SLUG, "from": 1, "to": 3})).json()
    assert preview["paragraphs"] == [P1, P2, SUBTITLE, P3]
    assert preview["location_label"].endswith("3절 말씀이신 하나님 · 말씀 1–3")

    content_id = await created(client, svc, jobs)
    prompt, kwargs = model.calls[0]
    assert prompt.startswith(
        "천성경 제1편 하나님 · 제1장 하나님의 존재와 속성 · 3절 말씀이신 하나님 · 말씀 1–3\n\n[원문]\n"
    )
    assert SUBTITLE not in prompt and kwargs["response_schema"] is SCHEMA
    base = f"/admin/hoondok/ai-daily/{content_id}"
    item = (await client.get(base)).json()
    assert item["status"] == "ready" and item["quote_ok"] is True
    assert item["source_paragraphs"] == [P1, P2, SUBTITLE, P3]
    assert item["generation_seconds"] is not None and item["generated_at"]

    # 원문에 없는 문장으로 고치면 저장은 되지만 편성이 막힌다
    bad = await client.patch(base, json={"version": item["version"], "draft": draft("빛은 어둠을 밝혀요.")})
    assert bad.status_code == 200 and bad.json()["quote_ok"] is False
    tomorrow = (today_kst() + timedelta(days=1)).isoformat()
    refused = await client.put(SCHEDULE, json={"days": [tomorrow], "content_id": content_id})
    assert refused.status_code == 400 and refused.json()["detail"] == "오늘의 문장이 원문과 다릅니다"
    stale = await client.patch(base, json={"version": item["version"], "draft": draft()})
    assert stale.status_code == 409
    fixed = await client.patch(base, json={"version": bad.json()["version"], "draft": draft()})
    assert fixed.json()["quote_ok"] is True
    # 보기·실천은 정확히 3개
    two = draft(discover_options=["하나", "둘"])
    assert (await client.patch(base, json={"version": fixed.json()["version"], "draft": two})).status_code == 422

    scheduled = await client.put(SCHEDULE, json={"days": [tomorrow], "content_id": content_id})
    assert scheduled.status_code == 200, scheduled.text
    assert scheduled.json() == [
        {
            "day": tomorrow,
            "content": {
                "id": content_id,
                "title": "빛이신 하늘",
                "location_label": item["location_label"],
                "status": "ready",
                "quote_ok": True,
            },
            "topic": None,
        }
    ]
    # 앞으로 편성된 글은 다시 만들기·지우기·원문과 다른 인용으로 고치기가 막힌다
    assert (await client.post(base + "/regenerate")).status_code == 409
    assert (await client.delete(base)).status_code == 409
    quoted = await client.patch(base, json={"version": fixed.json()["version"], "draft": draft("없는 문장")})
    assert quoted.status_code == 400
    assert (await client.get(base)).json()["next_aired"] == tomorrow

    # 오늘 편성분만 공개 API 로 나간다. 관리 정보는 빠진다
    other = await created(client, svc, jobs)
    empty = await client.get("/hoondok/ai-daily/today")
    assert empty.status_code == 200
    assert empty.json() is None
    today = await client.put(SCHEDULE, json={"days": [today_kst().isoformat()], "content_id": other})
    assert today.status_code == 200
    public = (await client.get("/hoondok/ai-daily/today")).json()
    assert public["id"] == other and public["content"]["key_sentence"] == "빛은 어둠을 밝힙니다."
    assert public["open_date"] == today_kst().isoformat()
    assert "model" not in public and "error_message" not in public

    # 편성에서 빼면 지울 수 있다
    cleared = await client.delete(SCHEDULE, params={"days": [tomorrow]})
    assert cleared.status_code == 204
    assert (await client.delete(base)).status_code == 204
    listed = (await client.get("/admin/hoondok/ai-daily")).json()
    assert [row["id"] for row in listed] == [other]


async def test_failed_generation_and_regenerate(api):
    client, svc, model, jobs, _ = api
    model.outcomes = [ApiError(503), ApiError(429), TimeoutError(), ApiError(503)]
    content_id = await created(client, svc, jobs)
    item = (await client.get(f"/admin/hoondok/ai-daily/{content_id}")).json()
    assert len(model.calls) == 4  # 첫 호출 + 재시도 3회
    assert item["status"] == "failed" and "503" in item["error_message"]
    failed = await client.put(SCHEDULE, json={"days": [today_kst().isoformat()], "content_id": content_id})
    assert failed.status_code == 409

    model.outcomes, model.calls = [ApiError(400)], []
    regenerated = await client.post(f"/admin/hoondok/ai-daily/{content_id}/regenerate")
    assert regenerated.status_code == 202 and regenerated.json()["status"] == "generating"
    await svc.run_generation(*jobs[-1])
    assert len(model.calls) == 1  # 일시 오류가 아니면 재시도하지 않는다

    model.outcomes = ['{"title": "형식이 틀림"}']
    await client.post(f"/admin/hoondok/ai-daily/{content_id}/regenerate")
    await svc.run_generation(*jobs[-1])
    item = (await client.get(f"/admin/hoondok/ai-daily/{content_id}")).json()
    assert item["status"] == "failed" and "형식" in item["error_message"]


async def test_generating_guards_and_stale_job(api):
    client, svc, model, jobs, _ = api
    content_id = await created(client, svc, jobs, run=False)
    base = f"/admin/hoondok/ai-daily/{content_id}"
    assert (await client.patch(base, json={"version": 1, "draft": draft()})).status_code == 409
    assert (
        await client.put(SCHEDULE, json={"days": [today_kst().isoformat()], "content_id": content_id})
    ).status_code == 409

    # 생성 중으로 남은 행을 다시 생성하면 옛 작업은 결과를 쓰지 않는다
    first = jobs[-1]
    await client.post(base + "/regenerate")
    model.outcomes = [json.dumps(draft("옛 작업 결과"), ensure_ascii=False)]
    await svc.run_generation(*first)
    assert (await client.get(base)).json()["status"] == "generating"
    model.outcomes = [json.dumps(draft(), ensure_ascii=False)]
    await svc.run_generation(*jobs[-1])
    item = (await client.get(base)).json()
    assert item["status"] == "ready" and item["draft"]["key_sentence"] == "빛은 어둠을 밝힙니다."


IMPORT = "/admin/hoondok/ai-daily/import"
CHECK = IMPORT + "/check"


def checked(raw, **over):
    return {"slug": SLUG, "from": 1, "to": 3, "raw": raw, **over}


def registered(body, **over):
    return {"slug": SLUG, "from": 1, "to": 3, "draft": body, "source_label": "ChatGPT", **over}


async def test_external_prompt_carries_source_and_output_keys(api):
    client, *_ = api
    result = await client.get("/admin/hoondok/ai-daily/prompt", params={"slug": SLUG, "from": 1, "to": 3})
    assert result.status_code == 200, result.text
    prompt = result.json()["prompt"]
    # Gemini 지시문에서 기도문 줄만 바꾼 외부용 지시문과 같은 입력을 쓴다
    label = "천성경 제1편 하나님 · 제1장 하나님의 존재와 속성 · 3절 말씀이신 하나님 · 말씀 1–3"
    assert prompt.startswith(EXTERNAL_SYSTEM + "\n\n" + build_prompt(label, [P1, P2, SUBTITLE, P3]))
    assert EXTERNAL_SYSTEM != SYSTEM and PRAYER_CLOSING in prompt and "공백 포함" in prompt
    assert "해요체 금지" in prompt and "가까운 사람, 가족" in prompt
    assert "- image_prompt (문자열): 그림 장면 묘사, 한국어 200~600자" in prompt and '"image_prompt":' in prompt
    assert SUBTITLE not in prompt and P1 in prompt and P3 in prompt
    for key in SCHEMA["required"]:
        assert f"- {key} (" in prompt and f'"{key}":' in prompt
    assert "discover_options (문자열 배열, 정확히 3개)" in prompt
    assert "key_paragraph (정수)" in prompt and "grounds (정수 배열)" in prompt
    assert "JSON 객체 하나만" in prompt and "코드블록" in prompt


async def test_import_check_then_register_edited_draft(api):
    client, svc, model, jobs, _ = api
    body = json.dumps(draft(), ensure_ascii=False, indent=2)
    raw = f"네, 만들어 드릴게요.\n```json\n{body}\n```\n도움이 되길 바라요!"
    checked_result = await client.post(CHECK, json=checked(raw))
    assert checked_result.status_code == 200, checked_result.text
    preview = checked_result.json()
    assert preview["quote_ok"] is True and preview["draft"]["title"] == "빛이신 하늘"
    assert preview["source_paragraphs"] == [P1, P2, SUBTITLE, P3]
    assert preview["location_label"].endswith("말씀 1–3")
    # 옛 형식(image_prompt·맺음말 없음)도 통과하고 알림만 붙는다
    assert any("image_prompt" in w for w in preview["warnings"])
    assert any("맺음말" in w for w in preview["warnings"])
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []  # 불러오기는 저장하지 않는다

    # 관리자가 고친 값 그대로 등록된다
    edited = {**preview["draft"], "title": "고쳐 쓴 제목", "apply_missions": ["하나", "둘", "셋"]}
    result = await client.post(IMPORT, json=registered(edited))
    assert result.status_code == 201, result.text
    item = result.json()
    assert item["status"] == "ready" and item["air_count"] == 0 and item["quote_ok"] is True
    assert item["draft"]["title"] == "고쳐 쓴 제목" and item["draft"]["apply_missions"] == ["하나", "둘", "셋"]
    assert item["model"] == "external:ChatGPT" and item["generation_seconds"] is None and item["generated_at"]
    assert item["source_paragraphs"] == [P1, P2, SUBTITLE, P3]  # 원문은 서버가 다시 뽑는다
    assert jobs == [] and model.calls == []  # 생성 작업을 띄우지 않는다

    # 인용 검사는 등록할 때 서버가 다시 한다 — 원문에 없는 문장은 저장되지만 편성이 막힌다
    bad = await client.post(IMPORT, json=registered(draft("빛은 어둠을 밝혀요.")))
    assert bad.status_code == 201 and bad.json()["quote_ok"] is False
    tomorrow = (today_kst() + timedelta(days=1)).isoformat()
    refused = await client.put(SCHEDULE, json={"days": [tomorrow], "content_id": bad.json()["id"]})
    assert refused.status_code == 400

    # 가져온 글도 다시 만들기를 하면 설정의 Gemini 모델로 돌아간다
    regenerated = await client.post(f"/admin/hoondok/ai-daily/{item['id']}/regenerate")
    assert regenerated.status_code == 202 and not regenerated.json()["model"].startswith("external:")


async def test_import_check_rejects_broken_results(api):
    client, *_ = api
    broken = await client.post(CHECK, json=checked('{"title": "빛이신 하늘", "opening": }'))
    assert broken.status_code == 422 and "JSON 형식" in broken.json()["detail"]
    nothing = await client.post(CHECK, json=checked("죄송해요, 만들 수 없어요."))
    assert nothing.status_code == 422 and "찾지 못했어요" in nothing.json()["detail"]
    two = await client.post(CHECK, json=checked(json.dumps(draft(discover_options=["하나", "둘"]), ensure_ascii=False)))
    assert two.status_code == 422
    assert "discover_options 정확히 3개여야 해요(지금 2개)" in two.json()["detail"]
    text_no = await client.post(CHECK, json=checked(json.dumps(draft(key_paragraph="첫째"), ensure_ascii=False)))
    assert text_no.status_code == 422 and "key_paragraph 정수여야 해요" in text_no.json()["detail"]
    assert (await client.post(CHECK, json=checked("x" * 20001))).status_code == 422
    assert (await client.post(IMPORT, json=registered(draft(), source_label=" "))).status_code == 422
    assert (await client.post(IMPORT, json=registered(draft(discover_options=["하나"])))).status_code == 422
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []


async def test_import_check_strict_file_requires_exact_json(api):
    """파일 업로드(strict)는 관대 파싱 없이 정해진 키만 가진 JSON 객체 하나만 받는다."""
    client, *_ = api
    body = json.dumps(draft(), ensure_ascii=False, indent=2)
    fenced = await client.post(CHECK, json=checked(f"```json\n{body}\n```", strict=True))
    assert fenced.status_code == 422 and "JSON 형식이 아니에요" in fenced.json()["detail"]
    listed = await client.post(CHECK, json=checked(f"[{body}]", strict=True))
    assert listed.status_code == 422 and "JSON 형식이 아니에요" in listed.json()["detail"]
    extra = await client.post(CHECK, json=checked(json.dumps({**draft(), "note": "덧붙임"}), strict=True))
    assert extra.status_code == 422 and "note 정해진 키가 아니에요" in extra.json()["detail"]
    without_prayer = {k: v for k, v in draft().items() if k != "prayer"}
    missing = await client.post(CHECK, json=checked(json.dumps(without_prayer), strict=True))
    assert missing.status_code == 422 and "prayer 키가 없어요" in missing.json()["detail"]

    ok = await client.post(CHECK, json=checked(body + "\n", strict=True))
    assert ok.status_code == 200 and ok.json()["draft"]["title"] == "빛이신 하늘"
    # 같은 여분 키도 붙여넣기(기본)에서는 받는다 — 관대 파싱은 그대로
    assert (await client.post(CHECK, json=checked(json.dumps({**draft(), "note": "덧붙임"})))).status_code == 200
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []


async def test_extraction_failure_and_range_validation(api):
    client, svc, *_ = api
    svc.source_client = FakeSource([CHUNK_B])  # 절 제목 줄이 없다
    failed = await client.post("/admin/hoondok/ai-daily", json={"slug": SLUG, "from": 1, "to": 3})
    assert failed.status_code == 422 and failed.json()["detail"] == EXTRACT_FAILED
    assert (await client.post("/admin/hoondok/ai-daily", json={"slug": SLUG, "from": 3, "to": 1})).status_code == 422
    assert (await client.post("/admin/hoondok/ai-daily", json={"slug": SLUG, "from": 1, "to": 18})).status_code == 422
    assert (
        await client.post("/admin/hoondok/ai-daily", json={"slug": "cheon-99-99-99", "from": 1, "to": 1})
    ).status_code == 404


SCHEDULE = "/admin/hoondok/ai-daily/schedule"


def day_after(n: int) -> str:
    return (today_kst() + timedelta(days=n)).isoformat()


async def test_schedule_past_today_multi_day_replace_and_clear(api):
    client, svc, _, jobs, _ = api
    first = await created(client, svc, jobs)
    second = await created(client, svc, jobs)

    past = await client.put(SCHEDULE, json={"days": [day_after(-1), day_after(1)], "content_id": first})
    assert past.status_code == 409 and "지난 날짜" in past.json()["detail"]
    assert (await client.put(SCHEDULE, json={"days": [day_after(0)], "content_id": first})).status_code == 200
    # 같은 글을 여러 날에 다시 편성할 수 있다. 겹친 날짜는 한 번만
    multi = await client.put(SCHEDULE, json={"days": [day_after(3), day_after(2), day_after(3)], "content_id": first})
    assert [row["day"] for row in multi.json()] == [day_after(2), day_after(3)]
    # 다른 글이 있던 날은 바꾼다
    assert (await client.put(SCHEDULE, json={"days": [day_after(3)], "content_id": second})).status_code == 200

    week = (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(6)})).json()
    assert [(row["day"], row["content"]["id"]) for row in week] == [
        (day_after(0), first),
        (day_after(2), first),
        (day_after(3), second),
    ]
    assert (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(62)})).status_code == 422
    assert (await client.get(SCHEDULE, params={"start": day_after(1), "end": day_after(0)})).status_code == 422
    many = [day_after(n) for n in range(32)]
    assert (await client.put(SCHEDULE, json={"days": many, "content_id": first})).status_code == 422
    assert (
        await client.put(SCHEDULE, json={"days": [day_after(1)], "content_id": str(uuid.uuid4())})
    ).status_code == 404

    async def no_right():
        return False

    svc.has_right = no_right
    assert (await client.put(SCHEDULE, json={"days": [day_after(1)], "content_id": first})).status_code == 403

    assert (await client.delete(SCHEDULE, params={"days": [day_after(-1)]})).status_code == 409
    assert (await client.delete(SCHEDULE, params={"days": [day_after(0), day_after(2)]})).status_code == 204
    week = (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(6)})).json()
    assert [row["day"] for row in week] == [day_after(3)]


async def test_schedule_topic_set_keep_and_clear(api):
    """API-HD-139 편성된 날의 주제(책갈피 주제 23개 중 하나). 글을 바꿔 넣어도 주제는 그날에 남는다."""
    client, svc, _, jobs, _ = api
    first = await created(client, svc, jobs)
    second = await created(client, svc, jobs)
    topic_path = f"{SCHEDULE}/topic"
    assert (
        await client.put(SCHEDULE, json={"days": [day_after(0), day_after(1)], "content_id": first})
    ).status_code == 200

    done = await client.put(topic_path, json={"days": [day_after(0), day_after(1)], "topic": "감사"})
    assert done.status_code == 200, done.text
    assert [(row["day"], row["topic"]) for row in done.json()] == [(day_after(0), "감사"), (day_after(1), "감사")]
    assert (await client.get("/hoondok/ai-daily/today")).json()["topic"] == "감사"

    replaced = await client.put(SCHEDULE, json={"days": [day_after(1)], "content_id": second})
    assert replaced.json()[0]["topic"] == "감사"

    assert (await client.put(topic_path, json={"days": [day_after(0)], "topic": None})).status_code == 200
    week = (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(6)})).json()
    assert [(row["day"], row["topic"]) for row in week] == [(day_after(0), None), (day_after(1), "감사")]
    assert (await client.get("/hoondok/ai-daily/today")).json()["topic"] is None

    assert (await client.put(topic_path, json={"days": [day_after(0)], "topic": "없는 주제"})).status_code == 422
    assert (await client.put(topic_path, json={"days": [day_after(-1)], "topic": "감사"})).status_code == 409
    # 편성 안 된 날이 섞이면 아무것도 바꾸지 않는다
    assert (
        await client.put(topic_path, json={"days": [day_after(0), day_after(2)], "topic": "기쁨"})
    ).status_code == 409
    week = (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(0)})).json()
    assert week[0]["topic"] is None


async def test_today_carries_work_title_and_hides_without_right(api):
    """오늘 훈독 판 제목은 권리 행의 책 이름. 권리 행이 빠지면 응답 자체가 null 이라 책 이름만 null 인 경우는 없다."""
    client, svc, _, jobs, session = api
    content_id = await created(client, svc, jobs)
    assert (await client.put(SCHEDULE, json={"days": [day_after(0)], "content_id": content_id})).status_code == 200
    assert (await client.get("/hoondok/ai-daily/today")).json()["work_title"] == "천성경"

    right = await svc.repo.right_for("천성경.pdf")
    assert right is not None
    await session.delete(right)
    await session.flush()
    assert (await client.get("/hoondok/ai-daily/today")).json() is None


def stored(start: int, end: int, slug: str = SLUG, status: str = "ready") -> AiDailyContent:
    """관리자 생성 흐름을 거치지 않고 보관함에 넣는 글(편성 판정에 필요한 초안 포함)."""
    return AiDailyContent(
        volume="천성경.pdf",
        toc_slug=slug,
        location_label=f"말씀 {start}–{end}",
        paragraph_from=start,
        paragraph_to=end,
        source_paragraphs=[P1],
        status=status,
        model="test",
        draft=draft(),
        quote_ok=True,
    )


async def test_today_carries_paragraph_count_volume_and_neighbor_ranges(api):
    """앞뒤 대목 = 같은 절에서 겹치지 않는 준비된 글 중 바로 앞·뒤 구간(편성 여부 무관, 번호만)."""
    client, svc, _, jobs, session = api
    content_id = await created(client, svc, jobs)  # 말씀 1–3, 절의 첫 구간
    await created(client, svc, jobs)  # 같은 범위를 다시 만든 글은 이웃이 아니다
    later = stored(15, 17)
    session.add_all(
        [
            stored(4, 6),
            stored(5, 9),
            later,
            stored(4, 4, status="failed"),  # 준비되지 않은 글은 세지 않는다
            stored(4, 5, slug="cheon-01-01-04"),  # 다른 절은 세지 않는다
        ]
    )
    await session.flush()
    assert (await client.put(SCHEDULE, json={"days": [day_after(0)], "content_id": content_id})).status_code == 200

    today = (await client.get("/hoondok/ai-daily/today")).json()
    assert today["paragraph_count"] == 17  # 목차의 절 말씀 수
    assert today["volume"] == "천성경.pdf"
    assert today["prev_range"] is None
    assert today["next_range"] == {"paragraph_from": 4, "paragraph_to": 6}

    # 절의 마지막 구간: 뒤는 없고, 앞은 끝이 가장 늦은 구간
    [slot] = await svc.repo.schedule_days([today_kst()])
    slot.content_id = later.id
    await session.flush()
    today = (await client.get("/hoondok/ai-daily/today")).json()
    assert today["id"] == str(later.id)
    assert today["prev_range"] == {"paragraph_from": 5, "paragraph_to": 9}
    assert today["next_range"] is None


def test_start_chunk_looks_only_after_jeol_heading():
    """말씀 번호가 절마다 1부터라 앞 절의 말씀은 잡지 않는다. 절 제목이 없으면 찾지 않는다."""
    chunks = [CHUNK_A, CHUNK_B]
    assert start_chunk(chunks, 3, "말씀이신 하나님", P1) == 0
    assert start_chunk(chunks, 3, "말씀이신 하나님", P3) == 1
    assert start_chunk(chunks, 3, "말씀이신 하나님", "1 앞 절 말씀입니다. (9-9, 1959.9.9)") is None
    assert start_chunk([CHUNK_B], 3, "말씀이신 하나님", P1) is None


async def test_today_carries_start_chunk_index_or_null(api):
    """책에서 읽기가 갈 원문 위치 = 오늘 구간 첫 말씀이 든 청크. 못 찾거나 원문 저장소가 없으면 null 이고 응답은 그대로 나간다."""
    client, svc, _, jobs, session = api
    # 말씀 1–3: 말씀 1 은 절 제목과 같은 첫 청크
    content_id = await created(client, svc, jobs)
    days = {"days": [day_after(0)], "content_id": content_id}
    assert (await client.put(SCHEDULE, json=days)).status_code == 200
    today = (await client.get("/hoondok/ai-daily/today")).json()
    assert today["start_chunk_index"] == 0

    third, missing, offline = stored(3, 3), stored(4, 4), stored(1, 1)
    third.source_paragraphs = [P3]
    missing.source_paragraphs = ["4 원문에 없는 말씀입니다. (0-0, 1900.1.1)"]
    session.add_all([third, missing, offline])
    await session.flush()
    [slot] = await svc.repo.schedule_days([today_kst()])

    async def today_for(row: AiDailyContent):
        slot.content_id = row.id
        await session.flush()
        response = await client.get("/hoondok/ai-daily/today")
        assert response.status_code == 200
        assert response.json()["id"] == str(row.id)
        return response.json()["start_chunk_index"]

    assert await today_for(third) == 1
    assert await today_for(missing) is None
    svc.source_client = None
    assert await today_for(offline) is None


class CountingSource(FakeSource):
    """scroll 횟수를 세고, hang 이면 응답하지 않는 원문 저장소."""

    def __init__(self, chunks):
        super().__init__(chunks)
        self.calls = 0
        self.hang = False

    async def scroll(self, collection_name, **kwargs):
        self.calls += 1
        if self.hang:
            await asyncio.sleep(60)
        return await super().scroll(collection_name, **kwargs)


async def test_start_chunk_index_waits_briefly_and_remembers_not_found(api, monkeypatch):
    """오늘 응답은 원문 저장소를 짧게만 기다린다. 못 찾은 글은 원문을 다시 읽지 않고, 일시 실패는 잠시 뒤 다시 찾는다."""
    _, svc, _, _, _ = api
    source = CountingSource([CHUNK_A, CHUNK_B])
    svc.source_client = source
    monkeypatch.setattr(ai_daily_service, "START_CHUNK_TIMEOUT", 0.05)

    missing = stored(4, 4)
    missing.source_paragraphs = ["4 원문에 없는 말씀입니다. (0-0, 1900.1.1)"]
    assert await svc.start_chunk_index(missing) is None
    assert await svc.start_chunk_index(missing) is None
    assert source.calls == 1

    slow = stored(3, 3)
    slow.source_paragraphs = [P3]
    source.hang = True
    assert await svc.start_chunk_index(slow) is None
    # 장애 동안은 다시 묻지 않는다
    assert await svc.start_chunk_index(slow) is None
    assert source.calls == 2
    # 다시 물을 시각이 지나면 찾는다
    source.hang = False
    ai_daily_service._START_RETRY_AT.pop((slow.id, slow.toc_slug, slow.paragraph_from))
    assert await svc.start_chunk_index(slow) == 1


async def test_today_switches_at_kst_five_am(api, monkeypatch):
    """새벽 0~5시는 전날 편성을 그대로 준다 — 서비스 하루는 KST 05:00 에 넘어간다."""
    client, _, _, _, session = api
    night, morning = stored(1, 3), stored(4, 6)
    session.add_all([night, morning])
    session.add_all(
        [
            AiDailySchedule(day=date(2030, 1, 1), content_id=night.id),
            AiDailySchedule(day=date(2030, 1, 2), content_id=morning.id),
        ]
    )
    await session.flush()

    def at(hour: int, minute: int):
        moment = datetime(2030, 1, 2, hour, minute, tzinfo=KST)
        monkeypatch.setattr(ai_daily_service, "today_kst", lambda: today_kst(moment))

    at(4, 59)
    before = (await client.get("/hoondok/ai-daily/today")).json()
    assert (before["open_date"], before["id"]) == ("2030-01-01", str(night.id))
    at(5, 0)
    after = (await client.get("/hoondok/ai-daily/today")).json()
    assert (after["open_date"], after["id"]) == ("2030-01-02", str(morning.id))


async def test_list_aggregates_and_delete_keeps_only_past_days(api):
    client, svc, _, jobs, session = api
    content_id = await created(client, svc, jobs)
    for n in (-3, -1):
        session.add(AiDailySchedule(day=today_kst() + timedelta(days=n), content_id=uuid.UUID(content_id)))
    await session.commit()
    assert (
        await client.put(SCHEDULE, json={"days": [day_after(0), day_after(5)], "content_id": content_id})
    ).status_code == 200

    [item] = (await client.get("/admin/hoondok/ai-daily")).json()
    assert item["air_count"] == 3  # 오늘 편성도 나간 것으로 센다
    assert item["last_aired"] == day_after(0) and item["next_aired"] == day_after(5)
    assert "published" not in item and "open_date" not in item

    base = f"/admin/hoondok/ai-daily/{content_id}"
    assert (await client.delete(base)).status_code == 409  # 오늘·앞으로 편성이 남았다
    assert (await client.delete(SCHEDULE, params={"days": [day_after(0), day_after(5)]})).status_code == 204
    # 지난 편성 기록만 남으면 그 기록과 함께 지운다 [가정]
    assert (await client.delete(base)).status_code == 204
    left = await svc.repo.schedule_between(today_kst() - timedelta(days=10), today_kst())
    assert left == []


async def test_fill_suggestions_prefer_never_aired_then_oldest(api):
    client, svc, _, jobs, session = api
    old = await created(client, svc, jobs)
    recent = await created(client, svc, jobs)
    fresh = await created(client, svc, jobs)
    session.add(AiDailySchedule(day=today_kst() - timedelta(days=10), content_id=uuid.UUID(old)))
    await session.commit()
    assert (await client.put(SCHEDULE, json={"days": [day_after(0)], "content_id": recent})).status_code == 200

    result = await client.get(SCHEDULE + "/fill-suggestions", params={"days": 5})
    assert result.status_code == 200, result.text
    # 빈 날(내일부터 4일): 한 번도 안 나간 글 → 마지막 편성이 오래된 글 순, 모자라면 처음부터 다시
    assert [(row["day"], row["content"]["id"]) for row in result.json()] == [
        (day_after(1), fresh),
        (day_after(2), old),
        (day_after(3), recent),
        (day_after(4), fresh),
    ]
    # 저장하지 않는다
    week = (await client.get(SCHEDULE, params={"start": day_after(0), "end": day_after(6)})).json()
    assert [row["day"] for row in week] == [day_after(0)]
    assert (await client.get(SCHEDULE + "/fill-suggestions", params={"days": 63})).status_code == 422


async def test_batch_create_is_all_or_nothing_and_runs_in_order(api):
    client, svc, model, jobs, _ = api
    item = {"slug": SLUG, "from": 1, "to": 3}
    assert (await client.post("/admin/hoondok/ai-daily/batch", json={"items": [item] * 8})).status_code == 422
    broken = await client.post(
        "/admin/hoondok/ai-daily/batch", json={"items": [item, {"slug": "cheon-99-99-99", "from": 1, "to": 1}]}
    )
    assert broken.status_code == 400 and broken.json()["detail"].startswith("2번째 범위")
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []

    result = await client.post("/admin/hoondok/ai-daily/batch", json={"items": [item, {**item, "to": 2}]})
    assert result.status_code == 202, result.text
    rows = result.json()
    assert [row["status"] for row in rows] == ["generating", "generating"]
    assert [cid for cid, _ in jobs] == [uuid.UUID(row["id"]) for row in rows]
    await svc.run_batch(jobs)
    assert len(model.calls) == 2 and model.calls[1][0].endswith(build_prompt(rows[1]["location_label"], [P1, P2]))
    listed = (await client.get("/admin/hoondok/ai-daily")).json()
    assert {row["status"] for row in listed} == {"ready"}


async def test_external_batch_prompt_check_and_import(api):
    client, *_ = api
    items = [{"slug": SLUG, "from": 1, "to": 3}, {"slug": SLUG, "from": 1, "to": 2}]
    prompt = await client.post("/admin/hoondok/ai-daily/prompt/batch", json={"items": items})
    assert prompt.status_code == 200, prompt.text
    text = prompt.json()["prompt"]
    assert text.startswith(EXTERNAL_SYSTEM) and "### 범위 1\n" in text and "### 범위 2\n" in text
    assert "JSON 배열 하나만" in text and "정확히 2개" in text
    assert [row["paragraph_to"] for row in prompt.json()["items"]] == [3, 2]
    assert (
        await client.post("/admin/hoondok/ai-daily/prompt/batch", json={"items": [items[0]] * 6})
    ).status_code == 422

    check = "/admin/hoondok/ai-daily/import/batch/check"
    raw = "결과입니다.\n" + json.dumps([draft(), draft(discover_options=["하나", "둘"])], ensure_ascii=False)
    checked_result = await client.post(check, json={"items": items, "raw": raw})
    assert checked_result.status_code == 200, checked_result.text
    first, second = checked_result.json()["items"]
    assert first["ok"] is True and first["preview"]["quote_ok"] is True and first["error"] is None
    assert second["ok"] is False and "discover_options" in second["error"] and second["preview"] is None
    one = json.dumps([draft()], ensure_ascii=False)
    short = await client.post(check, json={"items": items, "raw": one})
    assert short.status_code == 422 and "2개여야" in short.json()["detail"]
    single = await client.post(check, json={"items": items, "raw": json.dumps(draft()), "strict": True})
    assert single.status_code == 422 and "배열" in single.json()["detail"]
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []

    batch = "/admin/hoondok/ai-daily/import/batch"
    bad = await client.post(batch, json={"items": [registered(draft()), registered(draft(), slug="cheon-99-99-99")]})
    assert bad.status_code == 400 and bad.json()["detail"].startswith("2번째 범위")
    assert (await client.get("/admin/hoondok/ai-daily")).json() == []
    saved = await client.post(batch, json={"items": [registered(first["preview"]["draft"])]})
    assert saved.status_code == 201 and saved.json()[0]["model"] == "external:ChatGPT"
    assert len((await client.get("/admin/hoondok/ai-daily")).json()) == 1


def test_migration_copies_published_open_dates(tmp_path):
    """옛 공개 행(published + open_date)만 편성표로 옮긴다."""
    import importlib.util
    from pathlib import Path

    from alembic.migration import MigrationContext
    from alembic.operations import Operations
    from sqlalchemy import create_engine, text

    path = Path(__file__).parents[1] / "alembic/versions/zg7b8c9d0e1f_add_hoondok_ai_daily_schedule.py"
    spec = importlib.util.spec_from_file_location("schedule_migration", path)
    assert spec and spec.loader
    migration = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(migration)

    engine = create_engine(f"sqlite:///{tmp_path}/migration.db")
    SQLModel.metadata.create_all(engine, tables=[SQLModel.metadata.tables["hoondok_ai_daily_contents"]])

    def row(open_date, published):
        return AiDailyContent(
            volume="천성경.pdf",
            toc_slug=SLUG,
            location_label="위치",
            paragraph_from=1,
            paragraph_to=1,
            source_paragraphs=[P1],
            model="m",
            status="ready",
            open_date=open_date,
            published=published,
        )

    shown, hidden, undated = row(date(2026, 12, 1), True), row(date(2026, 12, 2), False), row(None, True)
    from sqlmodel import Session

    with Session(engine) as session:
        session.add_all([shown, hidden, undated])
        session.commit()
        shown_id = shown.id
    with engine.begin() as connection:
        with Operations.context(MigrationContext.configure(connection)):
            migration.upgrade()
        copied = connection.execute(text("SELECT day, content_id FROM hoondok_ai_daily_schedule")).all()
    assert copied == [("2026-12-01", shown_id.hex)]
    engine.dispose()


def test_admin_endpoints_require_authentication_and_csrf(admin_cookies):
    from fastapi.testclient import TestClient

    client = TestClient(app, follow_redirects=False)
    assert client.get("/admin/hoondok/ai-daily").status_code == 401
    client.cookies.update(admin_cookies)
    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4()}
    app.dependency_overrides[require_admin_gate] = lambda: {}
    try:
        assert client.post("/admin/hoondok/ai-daily", json={}).status_code == 403
        assert client.patch(f"/admin/hoondok/ai-daily/{uuid.uuid4()}", json={}).status_code == 403
        assert client.post("/admin/hoondok/ai-daily/import", json={}).status_code == 403
        assert client.post("/admin/hoondok/ai-daily/import/check", json={}).status_code == 403
        assert client.put("/admin/hoondok/ai-daily/schedule", json={}).status_code == 403
        assert client.delete("/admin/hoondok/ai-daily/schedule", params={"days": ["2026-12-10"]}).status_code == 403
        assert client.post("/admin/hoondok/ai-daily/batch", json={}).status_code == 403
        assert client.post("/admin/hoondok/ai-daily/import/batch", json={}).status_code == 403
        assert client.post(f"/admin/hoondok/ai-daily/{uuid.uuid4()}/images", files={}).status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_admin, None)
        app.dependency_overrides.pop(require_admin_gate, None)


# --- 그림 ---


def png(width=32, height=18, fmt="PNG") -> bytes:
    from io import BytesIO

    from PIL import Image

    buffer = BytesIO()
    Image.new("RGB", (width, height), (250, 240, 220)).save(buffer, format=fmt)
    return buffer.getvalue()


async def upload(client, content_id, blob=None, name="a.png", mime="image/png", **form):
    files = {"file": (name, blob if blob is not None else png(), mime)}
    return await client.post(f"/admin/hoondok/ai-daily/{content_id}/images", files=files, data=form)


async def test_image_upload_rules_and_default_placement(api, tmp_path):
    client, svc, _, jobs, _ = api
    content_id = await created(client, svc, jobs)

    gif = await upload(client, content_id, png(fmt="GIF"), "a.gif", "image/gif")
    assert gif.status_code == 422
    assert (await upload(client, content_id, b"not an image")).status_code == 422
    big = await upload(client, content_id, b"\0" * (10 * 1024 * 1024 + 1))
    assert big.status_code == 413

    scene = await upload(client, content_id, kind="scene")
    assert scene.status_code == 201, scene.text
    image = scene.json()["images"][0]
    assert (image["kind"], image["placement"], image["sort_order"]) == ("scene", "s3", 0)
    assert "position" not in image
    assert (image["width"], image["height"]) == (32, 18)
    assert image["url"] == f"/api/backend/admin/hoondok/ai-daily/{content_id}/images/{image['id']}"
    concept = (await upload(client, content_id, kind="concept", caption=" 퍼즐 ")).json()["images"]
    assert [(i["placement"], i["caption"]) for i in concept] == [("s2", "퍼즐"), ("s3", None)]
    # 자리는 발견(s2)·적용(s3) 두 곳뿐이다
    for gone in ("cover", "s1", "s4"):
        assert (await upload(client, content_id, placement=gone)).status_code == 422
    explicit = (await upload(client, content_id, kind="concept", placement="s3")).json()["images"]
    assert [(i["kind"], i["placement"], i["sort_order"]) for i in explicit if i["placement"] == "s3"] == [
        ("scene", "s3", 0),
        ("concept", "s3", 1),
    ]

    assert (await upload(client, content_id)).status_code == 201  # 4장째
    fifth = await upload(client, content_id)
    assert fifth.status_code == 409 and "4장" in fifth.json()["detail"]
    assert len(list((tmp_path / "media").iterdir())) == 4

    detail = (await client.get(f"/admin/hoondok/ai-daily/{content_id}")).json()
    assert len(detail["images"]) == 4
    admin_file = await client.get(detail["images"][0]["url"].removeprefix("/api/backend"))
    assert admin_file.status_code == 200 and admin_file.headers["content-type"] == "image/png"
    assert admin_file.headers["x-content-type-options"] == "nosniff"


async def test_image_edit_order_and_delete_removes_file(api, tmp_path):
    client, svc, _, jobs, _ = api
    content_id = await created(client, svc, jobs)
    first = (await upload(client, content_id)).json()["images"][0]["id"]
    second = (await upload(client, content_id)).json()["images"][1]["id"]
    version = (await client.get(f"/admin/hoondok/ai-daily/{content_id}")).json()["version"]
    base = f"/admin/hoondok/ai-daily/{content_id}/images"

    moved = (await client.patch(f"{base}/{second}", json={"sort_order": 0, "caption": "둘째"})).json()
    assert [(i["id"], i["sort_order"]) for i in moved["images"]] == [(second, 0), (first, 1)]
    assert moved["version"] == version  # 그림 작업은 글 버전을 올리지 않는다
    relocated = (await client.patch(f"{base}/{second}", json={"placement": "s2"})).json()
    by_id = {i["id"]: i for i in relocated["images"]}
    assert (by_id[second]["placement"], by_id[second]["caption"]) == ("s2", "둘째")
    assert (await client.patch(f"{base}/{second}", json={"placement": "cover"})).status_code == 422
    assert by_id[first]["sort_order"] == 0
    assert (await client.patch(f"{base}/{uuid.uuid4()}", json={"caption": "x"})).status_code == 404

    assert len(list((tmp_path / "media").iterdir())) == 2
    left = await client.delete(f"{base}/{first}")
    assert left.status_code == 200 and [i["id"] for i in left.json()["images"]] == [second]
    assert len(list((tmp_path / "media").iterdir())) == 1
    # 콘텐츠를 지우면 남은 그림 파일도 지운다
    assert (await client.delete(f"/admin/hoondok/ai-daily/{content_id}")).status_code == 204
    assert list((tmp_path / "media").iterdir()) == []


async def test_public_image_only_once_scheduled_day_arrives(api):
    client, svc, _, jobs, session = api
    content_id = await created(client, svc, jobs)
    image = (await upload(client, content_id)).json()["images"][0]
    public = f"/hoondok/ai-daily/{content_id}/images/{image['id']}"
    assert (await client.get(public)).status_code == 404  # 편성 전

    tomorrow = (today_kst() + timedelta(days=1)).isoformat()
    assert (await client.put(SCHEDULE, json={"days": [tomorrow], "content_id": content_id})).status_code == 200
    assert (await client.get(public)).status_code == 404  # 편성일 전
    assert (
        await client.put(SCHEDULE, json={"days": [today_kst().isoformat()], "content_id": content_id})
    ).status_code == 200
    shown = await client.get(public)
    assert shown.status_code == 200 and shown.headers["cache-control"] == "private, no-store"
    assert not session.in_transaction()  # 파일을 보내는 동안 커넥션을 쥐지 않는다
    today = (await client.get("/hoondok/ai-daily/today")).json()
    assert today["images"][0]["url"] == f"/api/backend{public}"
    assert (await client.get(f"/hoondok/ai-daily/{uuid.uuid4()}/images/{image['id']}")).status_code == 404


async def test_image_prompt_reflects_options(api):
    client, svc, _, jobs, _ = api
    content_id = await created(client, svc, jobs)
    url = f"/admin/hoondok/ai-daily/{content_id}/image-prompt"

    default = (await client.get(url)).json()
    assert default["placement"] == "s3" and default["kind"] == "scene"
    prompt = default["prompt"]
    assert (
        "빛이신 하늘" in prompt
        and "빛은 어둠을 밝힙니다." in prompt
        and "'적용' 화면의 AI 해설 상자 안, 해설 글 위" in prompt
    )
    assert "부드러운 디지털 일러스트" in prompt and "20~30대 청년" in prompt and "16:9 가로" in prompt
    assert "따뜻한 빛과 햇살로만" in prompt and "글자·숫자·로고를 넣지 마세요" in prompt
    assert "실존 인물이나 종교 지도자의 얼굴" in prompt and "폭력·공포" in prompt and "말씀에 없는 장면" in prompt

    params = {
        "kind": "concept",
        "style": "watercolor",
        "people": "family",
        "heaven_parent": "symbol",
        "ratio": "4:5",
        "text_in_image": "short",
    }
    concept = (await client.get(url, params=params)).json()
    assert concept["placement"] == "s2" and "'발견' 화면의 AI 해설 상자 안" in concept["prompt"]
    for text in ("퍼즐 조각", "수채화", "부부 또는 부모와 아이", "단순한 상징", "4:5 세로", "짧은 한국어 글귀"):
        assert text in concept["prompt"]
    # 사람이 없는 그림에서는 하늘부모님도 사람 형상 대신 빛으로
    alone = (await client.get(url, params={"people": "none", "heaven_parent": "human"})).json()["prompt"]
    assert "따뜻한 빛과 햇살로만" in alone and "실루엣" not in alone
    assert (await client.get(url, params={"style": "oil"})).status_code == 422

    pending = await created(client, svc, jobs, run=False)
    assert (await client.get(f"/admin/hoondok/ai-daily/{pending}/image-prompt")).status_code == 409


def test_chapter_range_ignores_third_level_sections():
    from types import SimpleNamespace

    def section(level, title, start, end):
        return SimpleNamespace(level=level, title=title, start_chunk_index=start, end_chunk_index=end)

    sections = [
        section(1, "하나님", 7, 322),
        section(2, "하나님의 존재와 속성", 10, 100),
        section(3, "하나님의 존재와 속성", 10, 43),
        section(2, "심정과 참사랑이신 하나님", 101, 200),
    ]
    entry = {"pyeon_title": "하나님", "jang_title": "하나님의 존재와 속성"}
    assert chapter_range(sections, entry) == (10, 100)


async def test_import_keeps_image_prompt_and_builds_fixed_prompt(api):
    client, *_ = api
    scene = "저녁 식탁에서 가족이 하루 이야기를 나누며 따뜻한 국을 나눠 담는 장면. 창밖에는 노을이 진다."
    body = {**draft(), "image_prompt": scene, "prayer": f"하늘부모님, 감사합니다. {PRAYER_CLOSING}"}
    preview = (await client.post(CHECK, json=checked(json.dumps(body, ensure_ascii=False), strict=True))).json()
    assert preview["warnings"] == [] and preview["draft"]["image_prompt"] == scene
    item = (await client.post(IMPORT, json=registered(preview["draft"]))).json()
    assert item["draft"]["image_prompt"] == scene  # 기존 draft JSON 칸에 담긴다
    result = (await client.get(f"/admin/hoondok/ai-daily/{item['id']}/image-prompt")).json()
    assert result["from_draft"] is True and result["placement"] == "s3"
    assert result["prompt"].startswith("오늘 훈독 화면에 넣을 그림. 부드러운 파스텔 수채 일러스트")
    assert scene in result["prompt"] and result["prompt"].endswith("말씀에 없는 사건을 덧붙이지 않음.")
