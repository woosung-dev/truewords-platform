"""공개 스냅샷·권리 철회·편집 충돌과 Tiptap 신뢰 경계."""

import uuid
from unittest.mock import AsyncMock

import pytest
from fastapi import HTTPException
from pydantic import ValidationError

from app.modules.hoondok.content_admin.summary_schemas import (
    SummaryActionInput,
    SummaryInput,
    SummaryUpdate,
)
from app.modules.hoondok.content_admin.summary_service import SummaryService
from app.modules.hoondok.models import ContentRight
from app.modules.hoondok.summary_models import SummaryRevision, SummaryUnit


def setup():
    right = ContentRight(volume="book", work_title="책", status="allowed", scope_full_text=True)
    data = SummaryInput(
        content_right_id=right.id,
        slug="unit-1",
        position=1,
        title="초안 제목",
        lead="소개",
        key_points=["정리"],
        body={
            "type": "doc",
            "content": [{"type": "paragraph", "content": [{"type": "text", "text": "해설"}]}],
        },
    )
    unit = SummaryUnit(content_right_id=right.id, slug=data.slug, draft=data.model_dump(mode="json"))
    repo = AsyncMock()
    repo.get.return_value = unit
    repo.right.return_value = right
    repo.assets.return_value = []
    repo.units.return_value = [unit]

    async def published_units(right_id=None):
        rows = []
        for u in await repo.units(right_id):
            if u.published_revision_id:
                revision = await repo.revision(u.published_revision_id)
                if revision:
                    rows.append((u, revision))
        return rows

    repo.published_units.side_effect = published_units
    svc = SummaryService(repo, "/tmp/summary-test")
    return svc, repo, unit, data, right


def test_rejects_unsafe_html_and_links():
    for body in [
        {"type": "html"},
        {
            "type": "doc",
            "content": [
                {
                    "type": "text",
                    "text": "bad",
                    "marks": [{"type": "link", "attrs": {"href": "javascript:alert(1)"}}],
                }
            ],
        },
    ]:
        with pytest.raises(ValidationError):
            SummaryInput(
                content_right_id=uuid.uuid4(),
                slug="test",
                position=1,
                title="제목",
                body=body,
            )


@pytest.mark.asyncio
async def test_draft_body_and_media_not_public():
    svc, repo, unit, data, right = setup()
    # 초안은 목록에 제목도 나오지 않는다 — 공개 개정본만 내보낸다.
    assert await svc.list_public() == []
    with pytest.raises(HTTPException) as err:
        await svc.detail(unit.id)
    assert err.value.status_code == 404
    with pytest.raises(HTTPException):
        await svc.media(unit.id, uuid.uuid4())


@pytest.mark.asyncio
async def test_edit_keeps_published_snapshot_and_resets_approval():
    svc, repo, unit, data, right = setup()
    payload = data.model_dump(mode="json")
    payload["title"] = "공개 제목"
    revision = SummaryRevision(unit_id=unit.id, version=1, payload=payload)
    unit.published_revision_id = revision.id
    unit.review_status = "published"
    repo.revision.return_value = revision
    update = SummaryUpdate(**data.model_dump(), version=1)
    await svc.update(unit.id, update, AsyncMock(), uuid.uuid4())
    assert unit.review_status == "draft"
    assert unit.version == 2
    listed = (await svc.list_public())[0]
    assert listed.title == "공개 제목"
    assert listed.published_at is not None
    right.status = "withdrawn"
    assert await svc.list_public() == []
    with pytest.raises(HTTPException):
        await svc.published(unit.id)


@pytest.mark.asyncio
async def test_detail_next_id_is_the_nearest_later_published_unit():
    svc, repo, _, data, right = setup()
    revisions = {}

    def unit_at(number: int, position: int, published: bool = True) -> SummaryUnit:
        payload = {**data.model_dump(mode="json"), "position": position}
        unit = SummaryUnit(id=uuid.UUID(int=number), content_right_id=right.id, slug=f"unit-{number}", draft=payload)
        if published:
            revision = SummaryRevision(unit_id=unit.id, version=1, payload=payload)
            revisions[revision.id] = revision
            unit.published_revision_id = revision.id
        return unit

    last, tied_first, first, draft, tied_second = units = [
        unit_at(5, 9),
        unit_at(4, 3),  # 순서가 같으면 먼저 읽힌 쪽 — id 는 일부러 더 크다
        unit_at(3, 1),
        unit_at(2, 2, published=False),
        unit_at(1, 3),
    ]
    repo.units.return_value = units
    repo.get.side_effect = lambda unit_id, lock=False: next(u for u in units if u.id == unit_id)
    repo.revision.side_effect = revisions.get
    assert (await svc.detail(first.id)).next_id == tied_first.id
    assert (await svc.detail(tied_first.id)).next_id == last.id
    assert (await svc.detail(tied_second.id)).next_id == last.id
    assert (await svc.detail(last.id)).next_id is None
    assert draft.published_revision_id is None


@pytest.mark.asyncio
async def test_review_transitions_and_stale_save():
    svc, repo, unit, data, right = setup()
    with pytest.raises(HTTPException) as err:
        await svc.action(
            unit.id,
            SummaryActionInput(action="publish", version=1),
            AsyncMock(),
            uuid.uuid4(),
        )
    assert err.value.status_code == 409
    await svc.action(
        unit.id,
        SummaryActionInput(action="request_review", version=1),
        AsyncMock(),
        uuid.uuid4(),
    )
    assert unit.review_status == "review"
    await svc.action(
        unit.id,
        SummaryActionInput(action="return_to_draft", version=2),
        AsyncMock(),
        uuid.uuid4(),
    )
    assert unit.review_status == "draft"
    with pytest.raises(HTTPException) as err:
        await svc.update(
            unit.id,
            SummaryUpdate(**data.model_dump(), version=1),
            AsyncMock(),
            uuid.uuid4(),
        )
    assert err.value.status_code == 409
    with pytest.raises(ValidationError):
        SummaryActionInput(action="approve", version=1)


@pytest.mark.parametrize(
    "node",
    [
        {"type": "doc", "content": "bad"},
        {"type": "doc", "content": [{"type": "paragraph", "attrs": [1]}]},
        {
            "type": "doc",
            "content": [
                {
                    "type": "paragraph",
                    "content": [{"type": "text", "text": "t", "marks": [None]}],
                }
            ],
        },
        {"type": "doc", "content": [{"type": "doc"}]},
        {"type": "doc", "content": [{"type": "text", "text": "root-inline"}]},
        {
            "type": "doc",
            "content": [{"type": "bulletList", "content": [{"type": "paragraph"}]}],
        },
    ],
)
def test_malformed_document_is_validation_error(node):
    with pytest.raises(ValidationError):
        SummaryInput(
            content_right_id=uuid.uuid4(),
            slug="test",
            position=1,
            title="제목",
            body=node,
        )


@pytest.mark.asyncio
async def test_source_validation_requires_exact_volume_and_snapshot():
    from app.modules.qdrant import QdrantPoint

    svc, repo, unit, data, right = setup()
    chunk_id = str(uuid.uuid4())
    data.source = data.source.model_copy(update={"text": "원문", "chunk_ids": [chunk_id]})
    svc.source_client = AsyncMock()
    svc.source_client.retrieve.return_value = [
        QdrantPoint(
            id=chunk_id,
            score=0,
            payload={"text": "원문 내용", "volume": "other", "chunk_index": 0},
        )
    ]
    with pytest.raises(HTTPException) as error:
        await svc.verify_source(data)
    assert error.value.status_code == 422
    svc.source_client.retrieve.return_value = [
        QdrantPoint(
            id=chunk_id,
            score=0,
            payload={"text": "원문 내용", "volume": "book", "chunk_index": 0},
        )
    ]
    await svc.verify_source(data)
    data.source.text = "원문에 없는 문장"
    with pytest.raises(HTTPException):
        await svc.verify_source(data)


def test_admin_endpoints_require_authentication_and_csrf():
    from fastapi.testclient import TestClient

    from app.main import app
    from app.modules.admin.dependencies import get_current_admin, require_admin_gate

    client = TestClient(app, follow_redirects=False)
    assert client.get("/admin/hoondok/ai-summaries/toc").status_code == 401
    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4()}
    app.dependency_overrides[require_admin_gate] = lambda: {}
    try:
        assert client.post("/admin/hoondok/ai-summaries", json={}).status_code == 403
    finally:
        app.dependency_overrides.pop(get_current_admin, None)
        app.dependency_overrides.pop(require_admin_gate, None)


@pytest.mark.asyncio
async def test_complete_review_publish_edit_and_withdraw_cycle():
    from types import SimpleNamespace

    from app.modules.hoondok.content_admin.summary_schemas import SummaryImage, SummarySource

    svc, repo, unit, data, right = setup()
    data.source = SummarySource(
        edition="판본",
        locator="1절",
        text="원문",
        chunk_ids=[str(uuid.uuid4())],
        verified=True,
        note="내부 검수 메모",
    )
    assets = [
        SimpleNamespace(id=uuid.uuid4(), mime_type="image/png"),
        SimpleNamespace(id=uuid.uuid4(), mime_type="image/png"),
    ]
    data.images = [
        SummaryImage(kind=kind, asset_id=a.id, alt="설명 그림", caption="캡션")
        for kind, a in zip(["concept", "scene"], assets, strict=False)
    ]
    unit.draft = data.model_dump(mode="json")
    repo.assets.return_value = assets
    revisions = {}

    async def save(row):
        if isinstance(row, SummaryRevision):
            revisions[row.id] = row
        return row

    async def revision(revision_id):
        return revisions.get(revision_id)

    repo.save.side_effect = save
    repo.revision.side_effect = revision
    svc.verify_source = AsyncMock()
    audit = AsyncMock()
    actor = uuid.uuid4()
    for action in ["request_review", "publish"]:
        await svc.action(
            unit.id,
            SummaryActionInput(action=action, version=unit.version),
            audit,
            actor,
        )
    detail = await svc.detail(unit.id)
    assert detail.title == data.title
    assert unit.review_status == "published"
    assert not hasattr(detail.source, "note")
    assert [i.kind for i in detail.images] == ["concept", "scene"]
    data.title = "새 초안 제목"
    await svc.update(unit.id, SummaryUpdate(**data.model_dump(), version=unit.version), audit, actor)
    assert (await svc.detail(unit.id)).title != data.title
    await svc.action(
        unit.id,
        SummaryActionInput(action="withdraw", version=unit.version),
        audit,
        actor,
    )
    with pytest.raises(HTTPException) as error:
        await svc.detail(unit.id)
    assert error.value.status_code == 404
    # 고친 작업본은 내린 뒤에도 draft — 검수 없이 다시 공개할 수 없다.
    assert unit.review_status == "draft"
    with pytest.raises(HTTPException) as error:
        await svc.action(
            unit.id,
            SummaryActionInput(action="publish", version=unit.version),
            audit,
            actor,
        )
    assert error.value.status_code == 409
    assert audit.log_audit.await_count == 4


@pytest.mark.asyncio
async def test_withdrawn_unit_can_return_to_published():
    svc, repo, unit, data, right = published_setup()
    audit, actor = AsyncMock(), uuid.uuid4()
    for action in ["publish", "withdraw"]:
        await svc.action(unit.id, SummaryActionInput(action=action, version=unit.version), audit, actor)
    assert unit.review_status == "withdrawn" and unit.published_revision_id is None
    assert await svc.list_public() == []
    await svc.action(unit.id, SummaryActionInput(action="publish", version=unit.version), audit, actor)
    assert unit.review_status == "published"
    assert (await svc.detail(unit.id)).title == data.title


@pytest.mark.asyncio
async def test_reversed_source_ids_cannot_publish_wrong_reader_start():
    from app.modules.hoondok.content_admin.summary_schemas import SummarySource
    from app.modules.qdrant import QdrantPoint

    svc, repo, unit, data, right = setup()
    first, second = str(uuid.uuid4()), str(uuid.uuid4())
    data.source = SummarySource(text="첫 단락 둘째 단락", chunk_ids=[second, first])
    svc.source_client = AsyncMock()
    svc.source_client.retrieve.return_value = [
        QdrantPoint(
            id=second,
            score=0,
            payload={"text": "둘째 단락", "volume": "book", "chunk_index": 1},
        ),
        QdrantPoint(
            id=first,
            score=0,
            payload={"text": "첫 단락", "volume": "book", "chunk_index": 0},
        ),
    ]
    with pytest.raises(HTTPException) as error:
        await svc.verify_source(data)
    assert error.value.status_code == 422
    assert "읽기 순서" in error.value.detail


def published_setup():
    """증거·물음·관리자 전용 필드까지 채운, 원문 전문 없는 새 계약 단위."""
    from types import SimpleNamespace

    from app.modules.hoondok.content_admin.summary_schemas import SummaryImage, SummarySource

    svc, repo, unit, data, right = setup()
    assets = [
        SimpleNamespace(id=uuid.uuid4(), mime_type="image/webp", filename="x.webp"),
        SimpleNamespace(id=uuid.uuid4(), mime_type="image/webp", filename="y.webp"),
    ]
    data.slug = unit.slug = "cheon-01-01-01"
    data.images = [
        SummaryImage(kind="concept", asset_id=assets[0].id, alt="개념", caption="c"),
        SummaryImage(kind="scene", asset_id=assets[1].id, alt="장면", caption="s"),
    ]
    data.evidence = [{"claim": "하나님은 원인적 존재다", "from": 1, "to": 3}]
    data.reflection_questions = ["나는 무엇으로 하나님을 느끼나요?"]
    data.uncertainty = ["관리자만 보는 비공개 확인 사항"]
    data.generation = {"text_model": "secret-model", "text_score": 91}
    data.source = SummarySource(
        edition="천성경 증보판",
        locator="제1편 1장 1절 말씀 1–43",
        sha256="a" * 64,
        paragraph_from=1,
        paragraph_to=43,
        note="내부 검수 메모",
    )
    unit.draft = data.model_dump(mode="json")
    unit.review_status = "review"
    repo.assets.return_value = assets
    revisions = {}

    async def save(row):
        if isinstance(row, SummaryRevision):
            revisions[row.id] = row
        return row

    async def revision(revision_id):
        return revisions.get(revision_id)

    repo.save.side_effect = save
    repo.revision.side_effect = revision
    repo.sections.return_value = [
        SimpleNamespace(level=1, title="하나님", position=1),
        SimpleNamespace(level=2, title="하나님의 존재와 속성", position=2),
        SimpleNamespace(level=1, title="참부모", position=3),
    ]
    return svc, repo, unit, data, right


@pytest.mark.asyncio
async def test_public_detail_hides_uncertainty_generation_and_review_note():
    svc, repo, unit, data, right = published_setup()
    await svc.action(
        unit.id,
        SummaryActionInput(action="publish", version=unit.version),
        AsyncMock(),
        uuid.uuid4(),
    )
    detail = await svc.detail(unit.id)
    body = detail.model_dump_json(by_alias=True)
    for secret in ["uncertainty", "generation", "secret-model", "비공개 확인", "내부 검수", "verified"]:
        assert secret not in body
    assert detail.evidence[0].model_dump()["from"] == 1
    assert detail.reflection_questions == data.reflection_questions
    assert detail.section_position == 2
    listed = (await svc.list_public())[0].model_dump_json()
    for secret in ["uncertainty", "secret-model", "비공개 확인"]:
        assert secret not in listed
    # 관리자 응답에는 남는다.
    admin = await svc.admin_item(unit)
    assert admin.uncertainty == data.uncertainty
    assert admin.generation.text_model == "secret-model"
    assert admin.model_dump(mode="json")["review_status"] == "published"


@pytest.mark.asyncio
async def test_public_list_and_detail_carry_book_series_from_rights_ledger():
    """요약 목록·상세의 책 묶음은 서고와 같은 원장 키(content_rights.book_series)다. 비어 있으면 null."""
    svc, repo, unit, data, right = published_setup()
    await svc.action(
        unit.id,
        SummaryActionInput(action="publish", version=unit.version),
        AsyncMock(),
        uuid.uuid4(),
    )
    for stored, expected in [(None, None), ("", None), ("천성경", "천성경")]:
        right.book_series = stored
        assert (await svc.list_public())[0].book_series == expected
        assert (await svc.detail(unit.id)).book_series == expected


@pytest.mark.asyncio
async def test_publish_requires_concept_and_scene_images_with_alt():
    svc, repo, unit, data, right = published_setup()
    unit.draft["images"] = unit.draft["images"][:1]
    with pytest.raises(HTTPException) as error:
        await svc.action(
            unit.id,
            SummaryActionInput(action="publish", version=unit.version),
            AsyncMock(),
            uuid.uuid4(),
        )
    assert error.value.status_code == 422
    with pytest.raises(ValidationError):
        SummaryInput(**{**data.model_dump(), "images": [data.images[0], data.images[0]]})
    with pytest.raises(ValidationError):
        SummaryInput(**{**data.model_dump(), "evidence": [{"claim": "x", "from": 5, "to": 2}]})


@pytest.mark.asyncio
async def test_status_is_serialized_lowercase_even_from_legacy_value():
    svc, repo, unit, data, right = setup()
    unit.review_status = "REVIEW"
    item = await svc.admin_item(unit)
    assert item.model_dump(mode="json")["review_status"] == "review"


@pytest.mark.asyncio
async def test_admin_toc_lists_all_199_verses_and_merges_unit_state():
    svc, repo, unit, data, right = published_setup()
    unit.draft["generation"]["text_score"] = 88
    rows = await svc.admin_toc()
    assert len(rows) == 199
    assert len({r.slug for r in rows}) == 199
    first = rows[0]
    assert first.slug == "cheon-01-01-01" and first.unit_id == unit.id
    assert first.status == "review" and first.image_count == 2 and first.text_score == 88
    assert all(r.status == "none" and r.unit_id is None for r in rows[1:])
    assert [r.slug for r in await svc.admin_toc(status="review")] == ["cheon-01-01-01"]
    pyeon2 = await svc.admin_toc(pyeon=2)
    assert pyeon2 and all(r.pyeon_no == 2 for r in pyeon2)
    assert await svc.admin_toc(status="published") == []


def test_toc_file_has_structure_only():
    from app.modules.hoondok.content_admin.scripture_toc import work_toc

    rows = work_toc("cheonseong")
    assert len(rows) == 199
    assert set(rows[0]) == {
        "slug",
        "pyeon_no",
        "pyeon_title",
        "jang_no",
        "jang_title",
        "jeol_no",
        "jeol_title",
        "paragraph_count",
    }


def test_pyeonghwa_toc_is_speech_units_with_chapters_only_in_4_14():
    """평화경은 편 › 연설문, 제4편 14 만 장 단위. slug 는 번호와 맞고 읽기 순서로 정렬된다."""
    from app.modules.hoondok.content_admin.scripture_toc import work_toc

    rows = work_toc("pyeonghwa")
    assert len(rows) == 182 and len({r["slug"] for r in rows}) == 182
    assert set(rows[0]) == {
        "slug",
        "pyeon_no",
        "pyeon_title",
        "item_no",
        "item_title",
        "toc_date",
        "chapter_no",
        "chapter_title",
        "paragraph_count",
    }
    order = [(r["pyeon_no"], r["item_no"], r["chapter_no"] or 0) for r in rows]
    assert order == sorted(order)
    for r in rows:
        slug = f"peace-{r['pyeon_no']:02d}-{r['item_no']:02d}"
        if r["chapter_no"] is not None:
            slug += f"-{r['chapter_no']:02d}"
        assert r["slug"] == slug and r["paragraph_count"] > 0
    chapters = [r for r in rows if r["chapter_no"] is not None]
    assert {(r["pyeon_no"], r["item_no"]) for r in chapters} == {(4, 14)}
    assert rows[0]["toc_date"] == "1972.2.4"


@pytest.mark.asyncio
async def test_admin_toc_by_work_and_paragraph_label():
    from types import SimpleNamespace

    from app.modules.hoondok.content_admin.scripture_toc import paragraph_label
    from app.modules.hoondok.content_admin.summary_service import section_position

    svc, repo, unit, data, right = published_setup()
    unit.slug = "peace-01-01"
    rows = await svc.admin_toc(work="pyeonghwa")
    assert len(rows) == 182 and rows[0].unit_id == unit.id
    assert rows[0].item_title == "하나님과 인간을 위한 이상세계" and rows[0].jang_no is None
    assert all(r.unit_id is None for r in await svc.admin_toc())  # 천성경 목차엔 없다
    assert (await svc.admin_item(unit)).paragraph_label == "문단"
    assert paragraph_label("cheon-01-01-01") == "말씀"
    assert paragraph_label("summary-abc") == "말씀"
    # 원문 뷰 목차의 편(1)·연설문(2) 제목으로 위치를 찾는다
    sections = [
        SimpleNamespace(level=1, title="참평화의 근본원리", position=1),
        SimpleNamespace(level=2, title="하나님과 인간을 위한 이상세계", position=2),
    ]
    assert section_position(sections, rows[0].model_dump()) == 2
    # 3단계(소제목)에 같은 제목이 있어도 연설문(2) 위치를 고른다
    deeper = [
        SimpleNamespace(level=1, title="참평화의 근본원리", position=1),
        SimpleNamespace(level=3, title="하나님과 인간을 위한 이상세계", position=2),
        SimpleNamespace(level=2, title="하나님과 인간을 위한 이상세계", position=3),
    ]
    assert section_position(deeper, rows[0].model_dump()) == 3


def test_admin_toc_endpoint_rejects_unknown_work():
    from fastapi.testclient import TestClient

    from app.main import app
    from app.modules.admin.dependencies import get_current_admin, require_admin_gate

    app.dependency_overrides[get_current_admin] = lambda: {"user_id": uuid.uuid4()}
    app.dependency_overrides[require_admin_gate] = lambda: {}
    try:
        res = TestClient(app).get("/admin/hoondok/ai-summaries/toc?work=wonri")
        assert res.status_code == 422
    finally:
        app.dependency_overrides.pop(get_current_admin, None)
        app.dependency_overrides.pop(require_admin_gate, None)


def test_bundled_manifest_matches_contract_without_source_text():
    """가져올 경전 요약은 계약을 통과하고, 원문 전문 없이 근거 단락 링크만 싣는다."""
    import json

    from app.modules.hoondok.content_admin.scripture_toc import TOC_DIR, WORKS, toc_index

    # 권리 원장 volume — 적재본 파일 이름
    volumes = {"천성경": "천성경.pdf", "평화경": "평화경.txt"}
    entries = json.loads((TOC_DIR / "manifest.json").read_text())
    for entry in entries:
        work, _ = toc_index()[entry["slug"]]
        assert entry["work_title"] == WORKS[work]["title"]
        assert not entry["source"].get("text")
        for image in entry["images"]:
            assert (TOC_DIR / image["file"]).is_file()
        payload = {k: v for k, v in entry.items() if k not in {"work_title", "images"}}
        data = SummaryInput.model_validate({**payload, "content_right_id": uuid.uuid4()})
        for evidence in data.evidence:
            # 링크가 있으면 적재 규칙 uuid5("{volume}:{chunk_index}") 와 맞아야 한다.
            if evidence.chunk_index is not None:
                volume = volumes[entry["work_title"]]
                assert evidence.chunk_id == str(uuid.uuid5(uuid.NAMESPACE_URL, f"{volume}:{evidence.chunk_index}"))


@pytest.mark.asyncio
async def test_evidence_link_follows_right_volume_not_stored_chunk_id():
    svc, repo, unit, data, right = published_setup()
    unit.draft["evidence"] = [{"claim": "근거", "from": 1, "to": 2, "chunk_index": 7, "chunk_id": "stale"}]
    await svc.action(
        unit.id,
        SummaryActionInput(action="publish", version=unit.version),
        AsyncMock(),
        uuid.uuid4(),
    )
    evidence = (await svc.detail(unit.id)).evidence[0]
    assert evidence.chunk_id == str(uuid.uuid5(uuid.NAMESPACE_URL, "book:7"))


@pytest.mark.asyncio
async def test_request_review_rejects_default_body_with_heading_only():
    svc, repo, unit, data, right = setup()
    unit.draft["body"] = {
        "type": "doc",
        "content": [
            {
                "type": "heading",
                "attrs": {"level": 2},
                "content": [{"type": "text", "text": "쉽게 풀어 읽기"}],
            },
            {"type": "paragraph"},
        ],
    }
    with pytest.raises(HTTPException) as error:
        await svc.action(
            unit.id,
            SummaryActionInput(action="request_review", version=unit.version),
            AsyncMock(),
            uuid.uuid4(),
        )
    assert error.value.status_code == 422


@pytest.mark.asyncio
async def test_update_with_same_source_range_skips_source_lookup():
    from app.modules.hoondok.content_admin.summary_schemas import SummarySource

    svc, repo, unit, data, right = setup()
    data.source_range_id = uuid.uuid4()
    data.source_range_version = 1
    data.source = SummarySource(edition="판본", locator="1절", text="원문", chunk_ids=["c"])
    unit.draft = data.model_dump(mode="json")
    svc.resolve_source = AsyncMock(side_effect=AssertionError("원문 재조회"))
    update = data.model_dump()
    update["title"] = "제목만 수정"
    update["source"] = dict(update["source"], verified=True)
    await svc.update(unit.id, SummaryUpdate(**update, version=1), AsyncMock(), uuid.uuid4())
    assert unit.draft["title"] == "제목만 수정"
    assert unit.draft["source"]["chunk_ids"] == ["c"]
    assert unit.draft["source"]["verified"] is True


# --- 근거 원문 미리보기 (GET /hoondok/ai-summaries/{id}/evidence/{index})
EVIDENCE_CHUNKS = [
    "의 실존을 인식하려고 하면 무리입니다. (3-10, 57.9.8, p. 24)\n"
    "5 인간은 누구나 자기가 태어나고 싶어서 태어난 사람이 없습니다. (67-267, 73.7.22, p. 24)\n"
    "6 남자와 여자가 서로 만나 생활합니다. (67-268, 73.7.22, p. 24)",
    "7 이 땅의 모든 것에는 원인이 있어야 됩니다. (28-282, 70.2.11)\n"
    "8 하나님은 이 우주의 원인적인 존재입니다. (89-75, 76.7.11, p. 25)",
]


async def published_with_evidence(slug="cheon-01-01-01"):
    from app.modules.qdrant import QdrantPoint

    svc, _repo, unit, _data, _right = published_setup()
    unit.slug = slug
    unit.draft["slug"] = slug
    unit.draft["evidence"] = [
        {"claim": "결과에는 원인이 있다", "from": 5, "to": 7, "chunk_index": 13},
        {"claim": "단락 없음", "from": 9, "to": 9},
    ]
    await svc.action(unit.id, SummaryActionInput(action="publish", version=unit.version), AsyncMock(), uuid.uuid4())
    client = AsyncMock()
    svc.source_client = client
    points = [(12, "앞 청크 꼬리"), (13, EVIDENCE_CHUNKS[0]), (14, EVIDENCE_CHUNKS[1])]
    client.scroll.return_value = (
        [QdrantPoint(id=str(uuid.uuid4()), score=0, payload={"text": t, "chunk_index": i}) for i, t in points],
        None,
    )
    return svc, unit, client


@pytest.mark.asyncio
async def test_evidence_source_cuts_exact_range_from_one_chunk_before():
    svc, unit, client = await published_with_evidence()
    got = await svc.evidence_source(unit.id, 0)
    assert got.exact is True
    assert [p.split(" ")[0] for p in got.paragraphs] == ["5", "6", "7"]
    # 저장된 시작 청크는 실데이터에서 한 칸 늦을 수 있어 한 칸 앞부터 읽는다
    query = client.scroll.call_args.kwargs["scroll_filter"]["must"][1]["range"]
    assert query["gte"] == 12


@pytest.mark.asyncio
async def test_evidence_source_falls_back_for_unnumbered_work_and_404s_unlinked():
    svc, unit, _client = await published_with_evidence(slug="peace-01-01")
    got = await svc.evidence_source(unit.id, 0)
    assert got.exact is False
    assert "인식하려고" in got.paragraphs[0]
    for index in (1, 2, -1):
        with pytest.raises(HTTPException) as error:
            await svc.evidence_source(unit.id, index)
        assert error.value.status_code == 404


@pytest.mark.asyncio
async def test_evidence_source_reports_source_failure_as_503():
    svc, unit, client = await published_with_evidence()
    client.scroll.side_effect = RuntimeError("down")
    with pytest.raises(HTTPException) as error:
        await svc.evidence_source(unit.id, 0)
    assert error.value.status_code == 503
