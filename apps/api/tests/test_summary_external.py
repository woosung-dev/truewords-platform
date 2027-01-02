"""말씀 AI 요약 외부 AI 만들기 — 목차(참부모경·창조원리), 단위 원문 추출, 프롬프트, 가져오기 검사·덮어쓰기, 삭제."""

import base64
import copy
import gzip
import json
import uuid
from pathlib import Path

import httpx
import pytest
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlmodel import SQLModel, select
from sqlmodel.ext.asyncio.session import AsyncSession

from app.core.errors import InvalidError
from app.main import app
from app.modules.admin.dependencies import get_admin_service, get_current_admin, require_admin_gate
from app.modules.admin.models import AdminAuditLog
from app.modules.admin.repository import AdminRepository
from app.modules.admin.service import AdminService
from app.modules.hoondok.content_admin.scripture_toc import WORKS, toc_index, work_toc
from app.modules.hoondok.content_admin.summary_external_service import SummaryExternalService
from app.modules.hoondok.content_admin.summary_external_text import check_summary, external_prompt, parse_items
from app.modules.hoondok.content_admin.summary_repository import SummaryRepository
from app.modules.hoondok.content_admin.summary_router import external_service, service
from app.modules.hoondok.content_admin.summary_service import SummaryService
from app.modules.hoondok.content_admin.summary_unit_text import (
    join_exact,
    missing_numbers,
    paragraph_count,
    unit_paragraphs,
)
from app.modules.hoondok.models import ContentRight, VolumeSection
from app.modules.hoondok.reading.section_rules import extract_sections
from app.modules.hoondok.summary_models import SummaryRevision, SummaryUnit

FIXTURES = Path(__file__).parent / "fixtures"
PNG = base64.b64decode("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR4nGP4//8/AAX+Av4N70a4AAAAAElFTkSuQmCC")


# --- 목차 ---


def skeleton(name):
    rows = json.loads(gzip.decompress((FIXTURES / name).read_bytes()))
    return [(int(i), str(t)) for i, t in rows]


def test_four_works_have_disjoint_slug_prefixes():
    assert set(WORKS) == {"cheonseong", "pyeonghwa", "chambumo", "changjo"}
    prefixes = {"cheonseong": "cheon-", "pyeonghwa": "peace-", "chambumo": "chambumo-", "changjo": "changjo-"}
    for work, prefix in prefixes.items():
        assert all(e["slug"].startswith(prefix) for e in work_toc(work))
    assert len(toc_index()) == sum(len(work_toc(w)) for w in WORKS)


def test_chambumo_toc_follows_production_sections():
    """목차 JSON 은 운영과 같은 청크 골격의 절 184개와 같은 순서·제목이다. 말씀 번호는 절마다 1부터."""
    toc = work_toc("chambumo")
    assert len(toc) == 184
    sections = extract_sections("chambumo_gyeong", skeleton("hoondok_chambumo_gyeong_skeleton.json.gz"))
    assert [e["jeol_title"] for e in toc] == [s["title"] for s in sections if s["level"] == 3]
    first = toc[0]
    assert first["slug"] == "chambumo-01-01-01"
    assert (first["pyeon_title"], first["jang_title"], first["jeol_title"]) == (
        "참부모님 현현과 참부모시대",
        "참부모의 복귀섭리사적 의미",
        "참부모는 인류의 참시조",
    )
    assert all(e["paragraph_count"] > 0 for e in toc)
    assert {e["pyeon_no"] for e in toc} == set(range(1, 14))


def test_changjo_toc_is_six_sections():
    toc = work_toc("changjo")
    sections = extract_sections("changjo_wonri", skeleton("hoondok_changjo_wonri_skeleton.json.gz"))
    assert [e["item_title"] for e in toc] == [s["title"] for s in sections if s["level"] == 2]
    assert [e["slug"] for e in toc] == [f"changjo-01-0{i}" for i in range(1, 7)]
    assert all(e["pyeon_title"] == "창조원리" for e in toc)


# --- 단위 원문 추출 ---

CHAMBUMO_CHUNKS = [
    # 편 차례 — 같은 절 제목이 쪽 번호와 함께 먼저 나온다
    "|차례|\n 제1장 가장\n  1절 가절\t24\n  2절 나절\t30\n제1편 가편\n 제1장 가장\n  1절 가절\n",
    "1 첫 말씀입니다. (053-166, 1972.02.19) p. 26",
    # 앞 청크 끝 "26" 의 6 과 우연히 겹치는 6 이 아니라 2 — 줄 첫머리가 아니면 겹침으로 보지 않는다
    "2 둘째 말씀입니다. (001-001, 1960.01.01) 3 셋째 말씀이 붙었습니다. (001-002, 1960.01.02)\n소제목 한 줄\n5 다섯째 말씀(원문에 4가 없다). (001-003, 1960.01.03)",
    "  2절 나절\n1 다음 절 말씀입니다.",
]


def test_chambumo_unit_text_splits_glued_numbers_and_stops_at_next_heading():
    paragraphs = unit_paragraphs(CHAMBUMO_CHUNKS, "가절", True)
    assert paragraphs is not None
    assert [p.number for p in paragraphs] == [1, 2, 3, None, 5]
    assert paragraph_count(paragraphs) == 5
    assert paragraphs[3].text == "소제목 한 줄"
    assert unit_paragraphs(CHAMBUMO_CHUNKS, "없는 절", True) is None


def test_subheading_page_numbers_and_missing_numbers():
    chunks = [
        "  1절 가절\nⅠ.피조세계를 창조하신 목적 44\n1920\n1 말씀입니다. (001-001, 1960.01.01)\n3 셋째입니다. (001-002, 1960.01.02)"
    ]
    paragraphs = unit_paragraphs(chunks, "가절", True)
    assert paragraphs is not None
    assert [p.text for p in paragraphs if p.number is None] == ["Ⅰ. 피조세계를 창조하신 목적"]
    assert missing_numbers(paragraphs) == [2]
    prompt = external_prompt([("a", "가", "말씀", 3, "1 가", (2,))])
    assert "없는 번호: 2" in prompt
    bad = result(evidence=[{"claim": "없는 번호", "from": 2, "to": 2}, *result()["evidence"][:2]])
    assert any("없는 말씀 번호" in e for e in check_summary(bad, False, 3, "말씀", "", (2,))[1])
    ok = result()["evidence"]
    spanning = result(evidence=[{"claim": "걸침", "from": 1, "to": 3}, ok[0], ok[2]])
    assert check_summary(spanning, False, 3, "말씀", "", (2,))[0] is not None


def test_join_exact_ignores_short_accidental_overlap():
    assert join_exact(["끝 p. 26", "6 타락이"]) == "끝 p. 26\n6 타락이"
    assert join_exact(["앞 문장\n제목 줄", "제목 줄\n다음"]) == "앞 문장\n제목 줄\n다음"


CHANGJO_CHUNKS = [
    "제\xa01\xa0장\xa0창\xa0조\xa0원\xa0리\n인간은 오랜 역사의 기간을 두고 고민하여 왔다.\n"
    "제\xa01 절 하나님의 이성성상과 피조세계\nⅠ. 하나님의 이성성상\n"
    "무형으로 계시는 하나님의 신성(神性)을 우리는 어떻게 알 수 있을 것인가? 그것은 피조세계를 관찰함으로써 알 수 있다.",
    "그것은 피조세계를 관찰함으로써 알 수 있다.\n이제 우리는 하나님의 신성을 알기 위하여 공통사실을 찾아 보기로 하자.\n"
    "존재하는 것은 무엇이든지 양성과 음성의 이성성상이 상대적 관계를 맺음으로써 존재하게 된다.\n"
    "제\xa02 절 만유원력과 수수작용 및 사위기대\nⅠ. 만유원력\n하나님은 영원히 자존하는 절대자이다.",
]
CHANGJO_SECTIONS = [
    (1, 1, "창조원리", 0, 1),
    (2, 2, "하나님의 이성성상과 피조세계", 0, 1),
    (3, 3, "하나님의 이성성상", 0, 1),
    (4, 2, "만유원력과 수수작용 및 사위기대", 1, 1),
    (5, 3, "만유원력", 1, 1),
]


def test_changjo_unit_text_numbers_plain_paragraphs():
    paragraphs = unit_paragraphs(CHANGJO_CHUNKS, "하나님의 이성성상과 피조세계", False)
    assert paragraphs is not None
    assert [p.number for p in paragraphs] == [None, 1, 2, 3]
    assert paragraphs[0].text == "Ⅰ. 하나님의 이성성상"


# --- 검사 ---


def body(label="문단", repeat=6):
    text = (
        "말씀은 피조세계를 살펴보면 하나님의 성품을 알 수 있다고 해요. 모든 존재가 양성과 음성으로 짝을 이룬다고 봐요."
    )
    return {
        "type": "doc",
        "content": [
            {"type": "heading", "attrs": {"level": 2}, "content": [{"type": "text", "text": "들어가며"}]},
            *[
                {"type": "paragraph", "content": [{"type": "text", "text": f"{text} ({label} {i % 3 + 1})"}]}
                for i in range(repeat)
            ],
        ],
    }


IMAGE_PROMPT = (
    "말씀 AI 요약 화면에 넣을 설명용 그림. 부드러운 수채화, 16:9 가로. 실존 인물의 얼굴이나 닮은 모습은 그리지 말고 "
    "인물은 뒷모습으로. 교단 로고·글자·숫자는 넣지 마세요. 밝고 따뜻한 색감."
)


def result(slug="changjo-01-01", **change):
    value = {
        "slug": slug,
        "title": "하나님의 이성성상과 피조세계",
        "lead": "피조세계를 살펴 하나님의 성품을 알아보는 절이에요.",
        "key_points": [
            "피조세계를 보면 하나님을 알 수 있어요.",
            "모든 존재는 짝을 이뤄요.",
            "그 짝은 하나님을 닮았어요.",
        ],
        "body": body(),
        "evidence": [
            {"claim": "피조세계를 보면 하나님을 알 수 있다고 해요.", "from": 1, "to": 1},
            {"claim": "공통사실을 찾아보자고 해요.", "from": 2, "to": 2},
            {"claim": "모든 존재는 이성성상으로 존재해요.", "from": 3, "to": 3},
        ],
        "reflection_questions": ["오늘 본 자연에서 짝을 이룬 것은 무엇이었나요?"],
        "uncertainty": [],
        "images": [
            {
                "kind": "concept",
                "alt": "양과 음이 맞물린 둥근 도해",
                "caption": "짝을 이룬 존재 · AI가 만든 설명용 이미지",
                "prompt": IMAGE_PROMPT,
            },
            {
                "kind": "scene",
                "alt": "들판에서 꽃을 바라보는 가족의 뒷모습",
                "caption": "자연 속 가족 · AI가 만든 설명용 이미지",
                "prompt": IMAGE_PROMPT,
            },
        ],
    }
    value.update(change)
    return value


def test_check_summary_rules():
    source = "[문단 1] 무형으로 계시는 하나님"
    summary, errors, _ = check_summary(result(), False, 3, "문단", source)
    assert summary is not None and errors == []
    bad = result(evidence=[{"claim": "범위 밖", "from": 2, "to": 9}] * 3)
    assert "문단 1–3 밖" in check_summary(bad, False, 3, "문단", source)[1][0]
    second = copy.deepcopy(result())
    second["lead"] = "2세 식구에게 들려주는 절이에요. 쉬운 말로 풀었어요."
    assert any("축복자녀" in e for e in check_summary(second, False, 3, "문단", source)[1])
    missing = result()
    del missing["images"]
    assert check_summary(missing, False, 3, "문단", source)[1] == ["images 키가 없어요"]
    extra = result(note="여분")
    assert check_summary(extra, False, 3, "문단", source)[0] is not None
    assert "note 정해진 키가 아니에요" in check_summary(extra, True, 3, "문단", source)[1]
    quoted = result(
        body=body()
        | {
            "content": [
                *body()["content"],
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": "‘원문에 없는 지어낸 인용 문장입니다’ (문단 1)"}],
                },
            ]
        }
    )
    assert any("인용" in w for w in check_summary(quoted, False, 3, "문단", source)[2])


def test_prompt_contains_rules_source_and_format():
    prompt = external_prompt([("changjo-01-01", "창조원리 제1장", "문단", 3, "[문단 1] 무형으로 계시는")])
    for needle in (
        "원문에 없는 교리",
        "축복자녀",
        "해요체",
        "공식 해설이 아니라",
        "근거 번호",
        "얼굴",
        "[문단 1] 무형으로",
        '"slug": "changjo-01-01"',
        "JSON 객체 하나만",
    ):
        assert needle in prompt
    # 개선 규칙: 책별 안내·그림 고정 문장·숫자·말한 사람 규칙
    for needle in (
        "[책별 안내]",
        "- 창조원리:",
        "말씀 AI 요약 화면에 넣을 설명용 그림. 부드러운 파스텔 수채",
        "대표 68명",
        "앞뒤 문맥으로 추정하지 않고",
        "| images |",
    ):
        assert needle in prompt
    assert "생전에…" not in prompt
    many = external_prompt([("a", "가", "말씀", 1, "1 가"), ("b", "나", "말씀", 1, "1 나")])
    assert "원소는 정확히 2개" in many


# --- HTTP: 프롬프트 → 검사 → 가져오기(덮어쓰기) → 삭제 ---


def test_parse_items_error_line_counts_text_before_json():
    # 붙여넣기 앞 설명 2줄을 버리고 읽어도 오류 줄 번호는 붙여넣기 전체 기준이어야 한다
    raw = 'AI 답입니다.\n```json\n{\n  "slug": "a",\n  "title": "b",,\n}\n```'
    with pytest.raises(InvalidError, match="5번째 줄"):
        parse_items(raw)


class FakeExternal(SummaryExternalService):
    """Qdrant 대신 고정 청크를 돌려준다."""

    async def chunks(self, volume, lo, hi):
        return CHANGJO_CHUNKS[lo : hi + 1]


@pytest.fixture
async def client(tmp_path, admin_cookies):
    engine = create_async_engine(f"sqlite+aiosqlite:///{tmp_path}/ext.db")
    async with engine.begin() as connection:
        await connection.run_sync(
            SQLModel.metadata.create_all,
            tables=[
                SQLModel.metadata.tables[name]
                for name in (
                    "content_rights",
                    "volume_sections",
                    "ai_summary_units",
                    "ai_summary_revisions",
                    "ai_summary_assets",
                    "admin_audit_logs",
                )
            ],
        )
    factory = async_sessionmaker(engine, class_=AsyncSession, expire_on_commit=False)
    async with factory() as session:
        session.add(ContentRight(work_title="창조원리", volume="창조원리.docx", status="allowed", scope_full_text=True))
        session.add_all(
            VolumeSection(volume="창조원리.docx", position=p, level=lv, title=t, start_chunk_index=s, end_chunk_index=e)
            for p, lv, t, s, e in CHANGJO_SECTIONS
        )
        await session.commit()
        svc = SummaryService(SummaryRepository(session), tmp_path / "media", None)
        app.dependency_overrides[service] = lambda: svc
        app.dependency_overrides[external_service] = lambda: FakeExternal(svc, None)
        app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.UUID(int=1)}
        app.dependency_overrides[require_admin_gate] = lambda: {}
        app.dependency_overrides[get_admin_service] = lambda: AdminService(AdminRepository(session))
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=app),
                base_url="http://test",
                headers={"X-Requested-With": "XMLHttpRequest"},
                cookies=admin_cookies,
            ) as http:
                yield http, session, tmp_path
        finally:
            app.dependency_overrides.clear()
    await engine.dispose()


BASE = "/admin/hoondok/ai-summaries"


@pytest.mark.asyncio
async def test_external_flow(client):
    http, session, tmp_path = client
    toc = (await http.get(BASE + "/toc", params={"work": "changjo"})).json()
    assert len(toc) == 6 and toc[0]["status"] == "none"
    assert len((await http.get(BASE + "/toc", params={"work": "chambumo"})).json()) == 184

    prompt = await http.post(BASE + "/external/prompt", json={"slugs": ["changjo-01-01"]})
    assert prompt.status_code == 200, prompt.text
    body_ = prompt.json()
    assert body_["items"][0]["paragraph_count"] == 3
    assert body_["items"][0]["paragraph_label"] == "문단"
    assert "[문단 1] 무형으로 계시는" in body_["prompt"]
    assert "【Ⅰ. 하나님의 이성성상】" in body_["prompt"]
    assert (await http.post(BASE + "/external/prompt", json={"slugs": ["nope"]})).status_code == 404

    raw = "다음은 결과예요\n```json\n" + json.dumps([result(), result(slug="nope")], ensure_ascii=False) + "\n```"
    checked = (await http.post(BASE + "/external/check", json={"raw": raw})).json()["items"]
    assert [i["ok"] for i in checked] == [True, False]
    assert checked[0]["existing_unit_id"] is None
    assert checked[0]["image_plans"][0]["prompt"] == IMAGE_PROMPT
    assert (await http.post(BASE + "/external/check", json={"raw": "JSON 없음"})).status_code == 422

    imported = (await http.post(BASE + "/external/import", json={"raw": raw, "source_label": "Claude Opus"})).json()[
        "items"
    ]
    assert imported[0]["saved"] and imported[0]["action"] == "created"
    assert not imported[1]["saved"]
    unit_id = imported[0]["unit_id"]
    detail = (await http.get(f"{BASE}/{unit_id}")).json()
    assert detail["review_status"] == "draft" and detail["paragraph_label"] == "문단"
    assert detail["group_title"] == "제1장 창조원리 · 제1절 하나님의 이성성상과 피조세계"
    assert detail["source"]["paragraph_to"] == 3 and detail["source"]["edition"] == "창조원리.docx"
    assert detail["evidence"][1]["chunk_index"] == 1
    assert detail["image_plans"][1]["kind"] == "scene"
    assert detail["generation"]["text_model"] == "Claude Opus"

    # 그림 올리기(기존 API) 후 공개본을 흉내 낸다 — 덮어쓰기는 작업본만 바꾸고 공개본·그림은 둔다
    uploaded = (await http.post(f"{BASE}/{unit_id}/media", files={"file": ("a.png", PNG, "image/png")})).json()
    unit = await session.get(SummaryUnit, uuid.UUID(unit_id))
    assert unit is not None
    unit.draft = dict(
        unit.draft, images=[{"kind": "concept", "asset_id": uploaded["id"], "alt": "옛 설명", "caption": ""}]
    )
    revision = SummaryRevision(unit_id=unit.id, version=unit.version, payload=unit.draft)
    session.add(revision)
    await session.flush()
    unit.published_revision_id = revision.id
    unit.review_status = "published"
    await session.flush()

    again = json.dumps(result(title="새 제목"), ensure_ascii=False)
    stale = (await http.post(BASE + "/external/import", json={"raw": again, "source_label": "Claude"})).json()
    assert not stale["items"][0]["saved"] and "version" in stale["items"][0]["errors"][0]
    check = (await http.post(BASE + "/external/check", json={"raw": again})).json()["items"][0]
    assert check["existing_published"] and check["existing_status"] == "published"
    over = (
        await http.post(
            BASE + "/external/import",
            json={"raw": again, "source_label": "Claude", "versions": {"changjo-01-01": check["existing_version"]}},
        )
    ).json()["items"][0]
    assert over["action"] == "overwritten"
    detail = (await http.get(f"{BASE}/{unit_id}")).json()
    assert detail["title"] == "새 제목" and detail["review_status"] == "draft" and detail["published"]
    assert detail["images"][0]["asset_id"] == uploaded["id"]
    assert detail["images"][0]["alt"] == "양과 음이 맞물린 둥근 도해"
    assert (await session.get(SummaryRevision, revision.id)).payload["title"] == "하나님의 이성성상과 피조세계"

    # 삭제 — 공개 중이면 409, 내린 뒤 지우면 그림 파일·개정본도 정리
    version = detail["version"]
    assert (await http.delete(f"{BASE}/{unit_id}", params={"version": version})).status_code == 409
    withdrawn = await http.post(f"{BASE}/{unit_id}/actions", json={"action": "withdraw", "version": version})
    assert withdrawn.status_code == 200, withdrawn.text
    version = withdrawn.json()["version"]
    assert (await http.delete(f"{BASE}/{unit_id}", params={"version": version - 1})).status_code == 409
    files = list((tmp_path / "media").iterdir())
    assert len(files) == 1
    assert (await http.delete(f"{BASE}/{unit_id}", params={"version": version})).status_code == 204
    assert not files[0].exists()
    assert (await http.get(f"{BASE}/{unit_id}")).status_code == 404
    assert (await session.execute(select(SummaryRevision))).scalars().all() == []
    actions = [a.action for a in (await session.execute(select(AdminAuditLog))).scalars().all()]
    assert "ai_summary.delete" in actions and "ai_summary.import_overwrite" in actions


@pytest.mark.asyncio
async def test_external_prompt_cheonseong_reads_chapter_window(client):
    """천성경은 장 구간 한 칸 앞부터 꼬리 청크까지 읽고, 다음 절 제목 앞에서 끊는다."""
    http, session, _ = client
    rows = work_toc("cheonseong")
    entry = next(e for e in rows if e["slug"] == "cheon-01-01-03")
    following = rows[rows.index(entry) + 1]
    sayings = [f"{n} 합성 말씀 {n}번 문장입니다. (1-{n}, 1960.1.1)" for n in range(1, entry["paragraph_count"] + 1)]
    lines = [
        "2절 앞 절 제목",
        "1 앞 절 말씀입니다. (9-9, 1959.9.9)",
        f"{entry['jeol_no']}절 {entry['jeol_title']}",
        *sayings,
        f"{following['jeol_no']}절 {following['jeol_title']}",
        "1 다음 절 말씀입니다. (2-1, 1961.1.1)",
    ]
    session.add(ContentRight(work_title="천성경", volume="천성경.pdf", status="allowed", scope_full_text=True))
    session.add_all(
        VolumeSection(volume="천성경.pdf", position=p, level=lv, title=t, start_chunk_index=s, end_chunk_index=e)
        for p, lv, t, s, e in [(1, 1, entry["pyeon_title"], 0, 90), (2, 2, entry["jang_title"], 5, 6)]
    )
    await session.commit()
    windows = []

    class FakeCheonseong(SummaryExternalService):
        async def chunks(self, volume, lo, hi):
            windows.append((volume, lo, hi))
            return ["\n".join(lines)]

    svc = app.dependency_overrides[service]()
    app.dependency_overrides[external_service] = lambda: FakeCheonseong(svc, None)
    response = await http.post(BASE + "/external/prompt", json={"slugs": [entry["slug"]]})
    assert response.status_code == 200, response.text
    data = response.json()
    assert windows == [("천성경.pdf", 4, 20)]
    assert data["items"][0]["paragraph_label"] == "말씀"
    assert data["items"][0]["paragraph_count"] == entry["paragraph_count"]
    assert all(saying in data["prompt"] for saying in sayings)
    assert "앞 절 말씀입니다" not in data["prompt"] and "다음 절 말씀입니다" not in data["prompt"]

    lines[2] = "제목이 없는 절"
    failed = await http.post(BASE + "/external/prompt", json={"slugs": [entry["slug"]]})
    assert failed.status_code == 422 and failed.json()["detail"] == "이 단위는 자동으로 원문을 찾지 못했어요"
